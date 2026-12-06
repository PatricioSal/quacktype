// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { LeaderboardResponseSchema } from "@typing-game/shared";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppDatabase } from "@/db";
import { schema, users } from "@/db/schema";
import { settleMatchResult } from "@/db/settlement";
import { handleGetLeaderboard } from "@/lib/leaderboard-service";
import type { AuthenticatedUser } from "@/lib/session";
import { GET as leaderboardRouteGet } from "../route";

const DRIZZLE_DIR = path.resolve(import.meta.dirname, "../../../../../drizzle");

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

async function seedUser(
  db: AppDatabase,
  user: { id: string; displayName: string; email: string },
): Promise<AuthenticatedUser> {
  await db.insert(users).values({
    id: user.id,
    name: user.displayName,
    email: user.email,
    displayName: user.displayName,
    image: null,
    plan: "free",
  });

  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    image: null,
    plan: "free",
    role: "user",
  };
}

describe("Live Global Leaderboard API (/api/leaderboard, PGlite real Postgres)", () => {
  let client: PGlite;
  let db: AppDatabase;
  let alice: AuthenticatedUser;
  let bob: AuthenticatedUser;
  let cara: AuthenticatedUser;
  let dan: AuthenticatedUser;

  beforeEach(async () => {
    const setup = await createTestDb();
    client = setup.client;
    db = setup.db;

    alice = await seedUser(db, {
      id: "user-alice",
      displayName: "Alice",
      email: "alice@example.com",
    });
    bob = await seedUser(db, {
      id: "user-bob",
      displayName: "Bob",
      email: "bob@example.com",
    });
    cara = await seedUser(db, {
      id: "user-cara",
      displayName: "Cara",
      email: "cara@example.com",
    });
    dan = await seedUser(db, {
      id: "user-dan",
      displayName: "Dan",
      email: "dan@example.com",
    });
  });

  afterEach(async () => {
    await client.close();
  });

  it("defaults to difficulty=easy, mode=single, limit=50 and returns public ranked entries ordered by bestWpmTenths DESC", async () => {
    await settleMatchResult(db, {
      matchId: "easy-bob",
      userId: bob.id,
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 1185,
      grossWpmTenths: 1210,
      accuracyBps: 9880,
      durationMs: 15_200,
      wordsTyped: 30,
      achievedAt: new Date("2026-12-05T10:00:00.000Z"),
    });
    await settleMatchResult(db, {
      matchId: "easy-alice",
      userId: alice.id,
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 1124,
      grossWpmTenths: 1150,
      accuracyBps: 9820,
      durationMs: 16_000,
      wordsTyped: 30,
      achievedAt: new Date("2026-12-05T11:00:00.000Z"),
    });
    // Tied WPM with Alice, earlier achievedAt -> ranks ahead of Alice
    await settleMatchResult(db, {
      matchId: "easy-cara",
      userId: cara.id,
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 1124,
      grossWpmTenths: 1140,
      accuracyBps: 9790,
      durationMs: 16_000,
      wordsTyped: 30,
      achievedAt: new Date("2026-12-05T09:00:00.000Z"),
    });
    // Separate bucket (hard multiplayer) must not appear in easy single
    await settleMatchResult(db, {
      matchId: "hard-mp-dan",
      userId: dan.id,
      mode: "multiplayer",
      roomType: "public",
      difficulty: "hard",
      isRanked: true,
      wpmTenths: 1400,
      grossWpmTenths: 1410,
      accuracyBps: 9950,
      durationMs: 25_000,
      wordsTyped: 60,
      placement: 1,
      playerCount: 4,
      achievedAt: new Date("2026-12-05T10:00:00.000Z"),
    });

    const result = await handleGetLeaderboard(new URLSearchParams(), {
      db,
      session: null,
    });

    expect(result.status).toBe(200);
    if (result.status !== 200) throw new Error("Expected 200");

    expect(() => LeaderboardResponseSchema.parse(result.body)).not.toThrow();
    expect(result.body.difficulty).toBe("easy");
    expect(result.body.mode).toBe("single");
    expect(result.body.totalPlayers).toBe(3);
    expect(result.body.currentUserRank).toBeNull();
    expect(result.body.currentUserEntry).toBeNull();
    expect(result.body.entries.map((entry) => [entry.rank, entry.userId, entry.bestWpmTenths])).toEqual([
      [1, bob.id, 1185],
      [2, cara.id, 1124],
      [3, alice.id, 1124],
    ]);
  });

  it("includes currentUserRank and currentUserEntry when authenticated even if ranked outside Top N limit", async () => {
    const scores = [
      { user: bob, wpm: 1300, matchId: "m-bob" },
      { user: cara, wpm: 1200, matchId: "m-cara" },
      { user: alice, wpm: 1100, matchId: "m-alice" },
      { user: dan, wpm: 964, matchId: "m-dan" },
    ];

    for (const item of scores) {
      await settleMatchResult(db, {
        matchId: item.matchId,
        userId: item.user.id,
        mode: "single",
        roomType: "solo",
        difficulty: "medium",
        isRanked: true,
        wpmTenths: item.wpm,
        grossWpmTenths: item.wpm + 20,
        accuracyBps: 9780,
        durationMs: 22_000,
        wordsTyped: 45,
        achievedAt: new Date("2026-12-05T12:00:00.000Z"),
      });
    }

    const params = new URLSearchParams({
      difficulty: "medium",
      mode: "single",
      limit: "2",
    });

    const result = await handleGetLeaderboard(params, {
      db,
      session: { id: dan.id },
    });

    expect(result.status).toBe(200);
    if (result.status !== 200) throw new Error("Expected 200");

    expect(result.body.entries).toHaveLength(2);
    expect(result.body.totalPlayers).toBe(4);
    expect(result.body.currentUserRank).toBe(4);
    expect(result.body.currentUserEntry).toMatchObject({
      rank: 4,
      userId: dan.id,
      displayName: "Dan",
      bestWpmTenths: 964,
      accuracyBps: 9780,
    });
  });

  it("rejects invalid difficulty, mode, or limit query parameters with 400", async () => {
    const invalidCases = [
      new URLSearchParams({ difficulty: "extreme" }),
      new URLSearchParams({ mode: "coop" }),
      new URLSearchParams({ limit: "0" }),
      new URLSearchParams({ limit: "101" }),
      new URLSearchParams({ limit: "abc" }),
    ];

    for (const params of invalidCases) {
      const res = await handleGetLeaderboard(params, { db, session: null });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: "INVALID_QUERY" });
    }
  });

  it("Review Focus #5: returns clean 200 empty LeaderboardResponse with X-Leaderboard-Storage: unconfigured when db is null or DATABASE_URL is unset", async () => {
    const serviceResult = await handleGetLeaderboard(
      new URLSearchParams({ difficulty: "hard", mode: "multiplayer", limit: "25" }),
      { db: null, session: { id: alice.id } },
    );

    expect(serviceResult.status).toBe(200);
    if (serviceResult.status !== 200) throw new Error("Expected 200");
    expect(() => LeaderboardResponseSchema.parse(serviceResult.body)).not.toThrow();
    expect(serviceResult.body).toEqual({
      difficulty: "hard",
      mode: "multiplayer",
      entries: [],
      totalPlayers: 0,
      currentUserRank: null,
      currentUserEntry: null,
    });
    expect(serviceResult.headers).toEqual({
      "X-Leaderboard-Storage": "unconfigured",
    });

    const originalDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      const routeResponse = await leaderboardRouteGet(
        new Request(
          "http://localhost:3000/api/leaderboard?difficulty=medium&mode=multiplayer",
          { method: "GET" },
        ),
      );

      expect(routeResponse.status).toBe(200);
      expect(routeResponse.headers.get("X-Leaderboard-Storage")).toBe(
        "unconfigured",
      );
      const body: unknown = await routeResponse.json();
      expect(() => LeaderboardResponseSchema.parse(body)).not.toThrow();
      expect(body).toEqual({
        difficulty: "medium",
        mode: "multiplayer",
        entries: [],
        totalPlayers: 0,
        currentUserRank: null,
        currentUserEntry: null,
      });

      const invalidRouteResponse = await leaderboardRouteGet(
        new Request("http://localhost:3000/api/leaderboard?limit=999", {
          method: "GET",
        }),
      );
      expect(invalidRouteResponse.status).toBe(400);
    } finally {
      if (originalDbUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = originalDbUrl;
      }
    }
  });
});
