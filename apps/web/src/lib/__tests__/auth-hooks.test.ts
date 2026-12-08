// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppDatabase } from "@/db";
import { schema, users } from "@/db/schema";
import { createAuthInstance } from "@/lib/auth";

const DRIZZLE_DIR = path.resolve(import.meta.dirname, "../../../drizzle");

async function applyGeneratedMigrations(client: PGlite): Promise<void> {
  const sqlFiles = readdirSync(DRIZZLE_DIR)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  expect(sqlFiles.length).toBeGreaterThan(0);

  for (const file of sqlFiles) {
    const migrationSql = readFileSync(path.join(DRIZZLE_DIR, file), "utf8");
    const statements = migrationSql
      .split("--> statement-breakpoint")
      .map((stmt) => stmt.trim())
      .filter((stmt) => stmt.length > 0);

    for (const statement of statements) {
      await client.exec(statement);
    }
  }
}

describe("Better Auth databaseHooks.user.create.before (PGlite + Drizzle)", () => {
  let client: PGlite;
  let db: AppDatabase;

  beforeEach(async () => {
    client = new PGlite();
    await applyGeneratedMigrations(client);
    db = drizzle(client, { schema }) as unknown as AppDatabase;
  });

  afterEach(async () => {
    await client.close();
  });

  it("forces plan='free', role='user', and safe displayName before persisting into Drizzle users table", async () => {
    const auth = createAuthInstance(
      { BETTER_AUTH_SECRET: "test-better-auth-secret-32-chars-minimum" },
      db,
    );
    const beforeHook = auth.options.databaseHooks?.user?.create?.before;
    expect(typeof beforeHook).toBe("function");

    const now = new Date("2026-12-08T12:00:00.000Z");

    // 1. Escalated plan/role & blank displayName are normalized before insert
    const firstResult = await beforeHook!({
      id: "user-hook-1",
      name: "Ada Lovelace",
      email: "ada@example.com",
      emailVerified: false,
      image: null,
      createdAt: now,
      updatedAt: now,
      displayName: "   ",
      plan: "pro",
      role: "admin",
    } as never);

    expect(firstResult).toBeTruthy();
    if (!firstResult || typeof firstResult !== "object" || !("data" in firstResult)) {
      throw new Error("Expected { data } return value from user.create.before");
    }

    expect(firstResult.data).toMatchObject({
      id: "user-hook-1",
      displayName: "Ada Lovelace",
      plan: "free",
      role: "user",
    });

    await db.insert(users).values(firstResult.data as typeof users.$inferInsert);

    const [persistedFirst] = await db
      .select()
      .from(users)
      .where(eq(users.id, "user-hook-1"));
    expect(persistedFirst).toMatchObject({
      id: "user-hook-1",
      name: "Ada Lovelace",
      email: "ada@example.com",
      displayName: "Ada Lovelace",
      plan: "free",
      role: "user",
    });

    // 2. Unusable name falls back to "Player", never email local-part
    const secondResult = await beforeHook!({
      id: "user-hook-2",
      name: "!!!",
      email: "private.user@example.com",
      emailVerified: false,
      image: null,
      createdAt: now,
      updatedAt: now,
      plan: "pro",
      role: "admin",
    } as never);

    if (!secondResult || typeof secondResult !== "object" || !("data" in secondResult)) {
      throw new Error("Expected { data } return value from user.create.before");
    }

    expect(secondResult.data).toMatchObject({
      id: "user-hook-2",
      displayName: "Player",
      plan: "free",
      role: "user",
    });

    await db.insert(users).values(secondResult.data as typeof users.$inferInsert);

    const [persistedSecond] = await db
      .select()
      .from(users)
      .where(eq(users.id, "user-hook-2"));
    expect(persistedSecond?.displayName).toBe("Player");
    expect(persistedSecond?.plan).toBe("free");
    expect(persistedSecond?.role).toBe("user");
  });
});
