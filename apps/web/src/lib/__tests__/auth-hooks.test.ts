// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppDatabase } from "@/db";
import { rateLimits, schema, users } from "@/db/schema";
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

  it("enforces Better Auth rateLimit via rate_limits customStorage and configured ipAddressHeaders", async () => {
    const auth = createAuthInstance(
      { BETTER_AUTH_SECRET: "test-better-auth-secret-32-chars-minimum" },
      db,
    );

    expect(auth.options.advanced?.ipAddress?.ipAddressHeaders).toEqual([
      "x-vercel-forwarded-for",
      "x-real-ip",
      "x-forwarded-for",
    ]);
    expect(auth.options.rateLimit?.enabled).toBe(true);
    expect(auth.options.rateLimit?.customRules).toMatchObject({
      "/sign-in/email": { window: 900, max: 10 },
      "/sign-up/email": { window: 900, max: 10 },
      "/change-password": { window: 900, max: 10 },
      "/change-email": { window: 900, max: 10 },
    });

    // Strict credential endpoint rule allows 10 requests per 15-minute (900s) window per IP.
    for (let i = 0; i < 10; i++) {
      const res = await auth.handler(
        new Request("http://localhost:3000/api/auth/sign-in/email", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-vercel-forwarded-for": "203.0.113.55",
          },
          body: JSON.stringify({
            email: "nobody@example.com",
            password: "wrong-password-123",
          }),
        }),
      );
      expect(res.status).not.toBe(429);
    }

    const blockedRes = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-vercel-forwarded-for": "203.0.113.55",
        },
        body: JSON.stringify({
          email: "nobody@example.com",
          password: "wrong-password-123",
        }),
      }),
    );
    expect(blockedRes.status).toBe(429);
    expect(Number(blockedRes.headers.get("X-Retry-After"))).toBeGreaterThan(60);

    const rows = await db.select().from(rateLimits);
    expect(rows.some((r) => r.key.startsWith("203.0.113.55|"))).toBe(true);
  });
});
