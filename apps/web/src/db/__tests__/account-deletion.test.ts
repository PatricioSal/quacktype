// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import {
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_VISUAL_SETTINGS,
} from "@typing-game/shared";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { handleDeleteAccount } from "../../lib/account-service";
import type { AppDatabase } from "../index";
import {
  accounts,
  friendships,
  leaderboardEntries,
  recentMatches,
  schema,
  sessions,
  userPreferences,
  userStats,
  users,
} from "../schema";
import { settleMatchResult } from "../settlement";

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

async function createTestDb(): Promise<{ client: PGlite; db: AppDatabase }> {
  const client = new PGlite();
  await applyGeneratedMigrations(client);
  const db = drizzle(client, { schema }) as unknown as AppDatabase;
  return { client, db };
}

async function seedFullUser(db: AppDatabase, id: string, label: string) {
  await db.insert(users).values({
    id,
    name: label,
    email: `${id}@example.com`,
    displayName: label,
    image: null,
    plan: "free",
  });

  await db.insert(sessions).values({
    id: `sess-${id}`,
    token: `token-${id}`,
    userId: id,
    expiresAt: new Date("2027-01-01T00:00:00.000Z"),
  });

  await db.insert(accounts).values({
    id: `acct-${id}`,
    accountId: `provider-acct-${id}`,
    providerId: "credential",
    userId: id,
    password: "scrypt-hashed-password-placeholder",
  });

  await db.insert(userPreferences).values({
    userId: id,
    visualSettings: { ...DEFAULT_VISUAL_SETTINGS },
    activeLayout: { ...DEFAULT_LAYOUT_CONFIG },
  });

  await settleMatchResult(db, {
    matchId: `match-${id}`,
    userId: id,
    mode: "single",
    roomType: "solo",
    difficulty: "easy",
    isRanked: true,
    wpmTenths: 980,
    grossWpmTenths: 1000,
    accuracyBps: 9800,
    durationMs: 18_000,
    wordsTyped: 30,
  });
}

describe("handleDeleteAccount (PGlite cascading deletion)", () => {
  let client: PGlite;
  let db: AppDatabase;

  beforeEach(async () => {
    const setup = await createTestDb();
    client = setup.client;
    db = setup.db;
  });

  afterEach(async () => {
    await client.close();
  });

  it("returns 401 when unauthenticated", async () => {
    const result = await handleDeleteAccount({
      db,
      session: null,
      confirmation: "DELETE",
    });

    expect(result).toEqual({
      status: 401,
      body: { error: "UNAUTHORIZED" },
    });
  });

  it("returns 503 when database is not configured", async () => {
    const result = await handleDeleteAccount({
      db: null,
      session: { id: "user-1" },
      confirmation: "DELETE",
    });

    expect(result).toEqual({
      status: 503,
      body: { error: "DATABASE_NOT_CONFIGURED" },
    });
  });

  it("returns 400 when confirmation is missing or does not exactly equal DELETE", async () => {
    await seedFullUser(db, "user-1", "Alice");

    for (const badConfirmation of [undefined, null, "", "delete", "DELETE "]) {
      const result = await handleDeleteAccount({
        db,
        session: { id: "user-1" },
        confirmation: badConfirmation,
      });

      expect(result).toEqual({
        status: 400,
        body: { error: "CONFIRMATION_REQUIRED" },
      });
    }

    const remainingUsers = await db
      .select()
      .from(users)
      .where(eq(users.id, "user-1"));
    expect(remainingUsers).toHaveLength(1);
  });

  it("returns 404 when the authenticated user no longer exists", async () => {
    const result = await handleDeleteAccount({
      db,
      session: { id: "ghost-user" },
      confirmation: "DELETE",
    });

    expect(result).toEqual({
      status: 404,
      body: { error: "USER_NOT_FOUND" },
    });
  });

  it("returns 200 and cascade-deletes all user rows across dependent tables while leaving other users intact", async () => {
    await seedFullUser(db, "user-1", "Alice");
    await seedFullUser(db, "user-2", "Bob");
    await seedFullUser(db, "user-3", "Carol");

    await db.insert(friendships).values([
      {
        userLowId: "user-1",
        userHighId: "user-2",
        requesterId: "user-1",
        status: "accepted",
      },
      {
        userLowId: "user-2",
        userHighId: "user-3",
        requesterId: "user-2",
        status: "accepted",
      },
    ]);

    const result = await handleDeleteAccount({
      db,
      session: { id: "user-1" },
      confirmation: "DELETE",
    });

    expect(result).toEqual({
      status: 200,
      body: { deleted: true },
    });

    // Verify all rows for user-1 are deleted via ON DELETE CASCADE
    expect(
      await db.select().from(users).where(eq(users.id, "user-1")),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(friendships)
        .where(eq(friendships.userLowId, "user-1")),
    ).toHaveLength(0);
    // Unrelated friendship (user-2 <-> user-3) remains intact
    expect(
      await db
        .select()
        .from(friendships)
        .where(eq(friendships.userLowId, "user-2")),
    ).toHaveLength(1);
    expect(
      await db.select().from(sessions).where(eq(sessions.userId, "user-1")),
    ).toHaveLength(0);
    expect(
      await db.select().from(accounts).where(eq(accounts.userId, "user-1")),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(userPreferences)
        .where(eq(userPreferences.userId, "user-1")),
    ).toHaveLength(0);
    expect(
      await db.select().from(userStats).where(eq(userStats.userId, "user-1")),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(leaderboardEntries)
        .where(eq(leaderboardEntries.userId, "user-1")),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(recentMatches)
        .where(eq(recentMatches.userId, "user-1")),
    ).toHaveLength(0);

    // Verify all rows for user-2 remain completely intact
    expect(
      await db.select().from(users).where(eq(users.id, "user-2")),
    ).toHaveLength(1);
    expect(
      await db.select().from(sessions).where(eq(sessions.userId, "user-2")),
    ).toHaveLength(1);
    expect(
      await db.select().from(accounts).where(eq(accounts.userId, "user-2")),
    ).toHaveLength(1);
    expect(
      await db
        .select()
        .from(userPreferences)
        .where(eq(userPreferences.userId, "user-2")),
    ).toHaveLength(1);
    expect(
      await db.select().from(userStats).where(eq(userStats.userId, "user-2")),
    ).toHaveLength(1);
    expect(
      await db
        .select()
        .from(leaderboardEntries)
        .where(eq(leaderboardEntries.userId, "user-2")),
    ).toHaveLength(1);
    expect(
      await db
        .select()
        .from(recentMatches)
        .where(eq(recentMatches.userId, "user-2")),
    ).toHaveLength(1);
  });
});
