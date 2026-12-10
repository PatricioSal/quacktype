// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import {
  LeaderboardResponseSchema,
  ProfileResponseSchema,
  type Difficulty,
  type MatchMode,
} from "@typing-game/shared";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppDatabase } from "../index";
import {
  leaderboardEntries,
  recentMatches,
  schema,
  userStats,
  users,
} from "../schema";
import {
  MAX_RECENT_MATCHES_PER_USER,
  getLeaderboard,
  getUserProfile,
  settleMatchResult,
} from "../settlement";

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

async function seedUser(
  db: AppDatabase,
  overrides: {
    id: string;
    name?: string;
    email?: string;
    displayName?: string;
    image?: string | null;
    plan?: "free" | "pro";
  },
) {
  await db.insert(users).values({
    id: overrides.id,
    name: overrides.name ?? overrides.displayName ?? overrides.id,
    email: overrides.email ?? `${overrides.id}@example.com`,
    displayName: overrides.displayName ?? overrides.name ?? overrides.id,
    image: overrides.image ?? null,
    plan: overrides.plan ?? "free",
  });
}

describe("db/index lazy initialization & static preview guard (Review Focus #5)", () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalVercelEnv = process.env.VERCEL_ENV;
  const originalStaticTestMode = process.env.STATIC_TEST_MODE;

  afterEach(() => {
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
    if (originalVercelEnv === undefined) {
      delete process.env.VERCEL_ENV;
    } else {
      process.env.VERCEL_ENV = originalVercelEnv;
    }
    if (originalStaticTestMode === undefined) {
      delete process.env.STATIC_TEST_MODE;
    } else {
      process.env.STATIC_TEST_MODE = originalStaticTestMode;
    }
    vi.resetModules();
  });

  it("imports db/index.ts without throwing when DATABASE_URL is absent, and throws descriptively only when getDb() is called", async () => {
    delete process.env.DATABASE_URL;
    delete process.env.VERCEL_ENV;
    delete process.env.STATIC_TEST_MODE;
    vi.resetModules();

    const dbModule = await import("../index");

    expect(dbModule.isStaticTestMode()).toBe(false);
    expect(dbModule.hasDatabaseUrl()).toBe(false);
    expect(() => dbModule.getDb()).toThrow(/DATABASE_URL/);

    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/test";
    expect(dbModule.hasDatabaseUrl()).toBe(true);
  });

  it("disables DB access when VERCEL_ENV is preview or STATIC_TEST_MODE is true even if DATABASE_URL is set", async () => {
    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/test";
    process.env.VERCEL_ENV = "preview";
    delete process.env.STATIC_TEST_MODE;
    vi.resetModules();

    const dbModule = await import("../index");

    expect(dbModule.isStaticTestMode()).toBe(true);
    expect(dbModule.hasDatabaseUrl()).toBe(false);
    expect(() => dbModule.getDb()).toThrow(/static testing mode/i);

    process.env.VERCEL_ENV = "production";
    expect(dbModule.isStaticTestMode()).toBe(false);
    expect(dbModule.hasDatabaseUrl()).toBe(true);

    process.env.STATIC_TEST_MODE = "true";
    expect(dbModule.isStaticTestMode()).toBe(true);
    expect(dbModule.hasDatabaseUrl()).toBe(false);
    expect(() => dbModule.getDb()).toThrow(/static testing mode/i);
  });
});

describe("atomic bounded match settlement (PGlite real Postgres)", () => {
  let client: PGlite;
  let db: AppDatabase;

  beforeEach(async () => {
    const setup = await createTestDb();
    client = setup.client;
    db = setup.db;
    await seedUser(db, {
      id: "user-1",
      name: "Alice",
      displayName: "Alice",
      email: "alice@example.com",
    });
  });

  afterEach(async () => {
    await client.close();
  });

  it("inserts ranked PB, never lowers PB on slower run while updating running avg, and updates PB on faster run", async () => {
    const t1 = new Date("2026-12-05T10:00:00.000Z");
    const t2 = new Date("2026-12-05T10:05:00.000Z");
    const t3 = new Date("2026-12-05T10:10:00.000Z");
    const t4 = new Date("2026-12-05T10:15:00.000Z");

    // 1. Initial ranked run: 95.0 WPM (950 tenths) -> new PB
    const first = await settleMatchResult(db, {
      matchId: "m-1",
      userId: "user-1",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 950,
      grossWpmTenths: 980,
      accuracyBps: 9700,
      durationMs: 18_947,
      wordsTyped: 30,
      achievedAt: t1,
    });

    expect(first).toEqual({
      alreadySettled: false,
      isNewPersonalBest: true,
      isRanked: true,
      flagged: false,
      matchId: "m-1",
    });

    // 2. Slower ranked run: 82.0 WPM (820 tenths) -> keeps 950 PB, updates running avg to (950+820)/2 = 885
    const second = await settleMatchResult(db, {
      matchId: "m-2",
      userId: "user-1",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 820,
      grossWpmTenths: 850,
      accuracyBps: 9900,
      durationMs: 21_951,
      wordsTyped: 30,
      achievedAt: t2,
    });

    expect(second.alreadySettled).toBe(false);
    expect(second.isNewPersonalBest).toBe(false);

    let pbs = await db
      .select()
      .from(leaderboardEntries)
      .where(eq(leaderboardEntries.userId, "user-1"));
    expect(pbs).toHaveLength(1);
    expect(pbs[0]?.bestWpmTenths).toBe(950);
    expect(pbs[0]?.accuracyBps).toBe(9700);
    expect(pbs[0]?.matchId).toBe("m-1");

    let [stats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-1"));
    expect(stats?.gamesPlayed).toBe(2);
    expect(stats?.totalWordsTyped).toBe(60);
    expect(stats?.avgWpmTenths).toBe(885);

    // 3. Tied ranked run: 95.0 WPM (950 tenths) -> keeps earlier achievedAt and matchId
    const tie = await settleMatchResult(db, {
      matchId: "m-3",
      userId: "user-1",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 950,
      grossWpmTenths: 960,
      accuracyBps: 9950,
      durationMs: 18_947,
      wordsTyped: 30,
      achievedAt: t3,
    });
    expect(tie.isNewPersonalBest).toBe(false);

    pbs = await db
      .select()
      .from(leaderboardEntries)
      .where(eq(leaderboardEntries.userId, "user-1"));
    expect(pbs[0]?.matchId).toBe("m-1");
    expect(pbs[0]?.achievedAt.toISOString()).toBe(t1.toISOString());

    // 4. Faster ranked run: 112.0 WPM (1120 tenths) -> updates PB to 1120
    const fourth = await settleMatchResult(db, {
      matchId: "m-4",
      userId: "user-1",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 1120,
      grossWpmTenths: 1150,
      accuracyBps: 9850,
      durationMs: 16_071,
      wordsTyped: 30,
      achievedAt: t4,
    });

    expect(fourth.isNewPersonalBest).toBe(true);

    pbs = await db
      .select()
      .from(leaderboardEntries)
      .where(eq(leaderboardEntries.userId, "user-1"));
    expect(pbs).toHaveLength(1);
    expect(pbs[0]?.bestWpmTenths).toBe(1120);
    expect(pbs[0]?.accuracyBps).toBe(9850);
    expect(pbs[0]?.matchId).toBe("m-4");
    expect(pbs[0]?.achievedAt.toISOString()).toBe(t4.toISOString());

    [stats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-1"));
    expect(stats?.gamesPlayed).toBe(4);
    expect(stats?.totalWordsTyped).toBe(120);
  });

  it("records unranked and flagged runs in recent_matches and user_stats without touching leaderboard_entries or multiplayer_wins", async () => {
    const unranked = await settleMatchResult(db, {
      matchId: "m-unranked",
      userId: "user-1",
      mode: "single",
      roomType: "solo",
      difficulty: "medium",
      isRanked: false,
      wpmTenths: 1050,
      grossWpmTenths: 1200,
      accuracyBps: 8100,
      durationMs: 25_000,
      wordsTyped: 45,
      telemetrySummary: {
        meanIkiMs: 95,
        stdDevIkiMs: 24,
        pasteBlockedCount: 0,
      },
    });

    expect(unranked.isRanked).toBe(false);
    expect(unranked.isNewPersonalBest).toBe(false);
    expect(unranked.flagged).toBe(false);

    const flagged = await settleMatchResult(db, {
      matchId: "m-flagged",
      userId: "user-1",
      mode: "multiplayer",
      roomType: "public",
      difficulty: "medium",
      isRanked: true,
      wpmTenths: 2950,
      grossWpmTenths: 3000,
      accuracyBps: 10_000,
      durationMs: 9_000,
      wordsTyped: 45,
      placement: 1,
      playerCount: 4,
      flagged: true,
      flagReason: "WPM_CEILING_EXCEEDED",
      telemetrySummary: {
        meanIkiMs: 20,
        stdDevIkiMs: 1,
        pasteBlockedCount: 2,
      },
    });

    expect(flagged.isRanked).toBe(false);
    expect(flagged.flagged).toBe(true);
    expect(flagged.isNewPersonalBest).toBe(false);

    const pbs = await db
      .select()
      .from(leaderboardEntries)
      .where(eq(leaderboardEntries.userId, "user-1"));
    expect(pbs).toHaveLength(0);

    const matches = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.userId, "user-1"));
    expect(matches).toHaveLength(2);

    const [stats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-1"));
    expect(stats?.gamesPlayed).toBe(2);
    expect(stats?.cleanGamesPlayed).toBe(1);
    expect(stats?.multiplayerWins).toBe(0);
    expect(stats?.totalWordsTyped).toBe(45);
    expect(stats?.avgWpmTenths).toBe(1050);
  });

  it("flagged run leaves avgWpmTenths unchanged", async () => {
    // 1. Baseline unflagged run: 90.0 WPM, 30 words
    await settleMatchResult(db, {
      matchId: "m-clean-before-flag",
      userId: "user-1",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 900,
      grossWpmTenths: 920,
      accuracyBps: 9800,
      durationMs: 20_000,
      wordsTyped: 30,
    });

    // 2. Flagged run: 310.0 WPM, 45 words, public 1st place -> should NOT alter avgWpmTenths or totalWordsTyped
    const flaggedOutcome = await settleMatchResult(db, {
      matchId: "m-flagged-after-clean",
      userId: "user-1",
      mode: "multiplayer",
      roomType: "public",
      difficulty: "medium",
      isRanked: true,
      wpmTenths: 3100,
      grossWpmTenths: 3150,
      accuracyBps: 10_000,
      durationMs: 8_700,
      wordsTyped: 45,
      placement: 1,
      playerCount: 3,
      flagged: true,
      flagReason: "IMPLAUSIBLE_WPM",
    });

    expect(flaggedOutcome.flagged).toBe(true);
    expect(flaggedOutcome.isRanked).toBe(false);
    expect(flaggedOutcome.isNewPersonalBest).toBe(false);

    const matches = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.userId, "user-1"));
    expect(matches).toHaveLength(2);
    expect(matches.find((m) => m.id === "m-flagged-after-clean")?.flagged).toBe(
      true,
    );

    const [stats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-1"));
    expect(stats?.gamesPlayed).toBe(2);
    expect(stats?.cleanGamesPlayed).toBe(1);
    expect(stats?.multiplayerWins).toBe(0);
    expect(stats?.totalWordsTyped).toBe(30);
    expect(stats?.avgWpmTenths).toBe(900);

    // 3. First-ever run flagged -> gamesPlayed=1, cleanGamesPlayed=0, totalWordsTyped=0, avgWpmTenths=0
    await seedUser(db, { id: "user-first-flagged", displayName: "FlaggedFirst" });
    await settleMatchResult(db, {
      matchId: "m-first-flagged",
      userId: "user-first-flagged",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 2900,
      grossWpmTenths: 2950,
      accuracyBps: 10_000,
      durationMs: 6_000,
      wordsTyped: 30,
      flagged: true,
      flagReason: "IMPLAUSIBLE_WPM",
    });
    const [firstFlaggedStats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-first-flagged"));
    expect(firstFlaggedStats?.gamesPlayed).toBe(1);
    expect(firstFlaggedStats?.cleanGamesPlayed).toBe(0);
    expect(firstFlaggedStats?.totalWordsTyped).toBe(0);
    expect(firstFlaggedStats?.avgWpmTenths).toBe(0);
    expect(firstFlaggedStats?.multiplayerWins).toBe(0);
  });

  it("keeps avgWpmTenths unskewed when a flagged first sprint (0 WPM) is followed by a clean 100.0 WPM sprint", async () => {
    await seedUser(db, { id: "user-flagged-zero", displayName: "FlaggedZero" });

    // 1. Flagged first sprint (0 WPM) -> gamesPlayed=1, cleanGamesPlayed=0, avgWpmTenths=0
    await settleMatchResult(db, {
      matchId: "m-zero-flagged-1",
      userId: "user-flagged-zero",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 0,
      grossWpmTenths: 0,
      accuracyBps: 10_000,
      durationMs: 1_000,
      wordsTyped: 30,
      flagged: true,
      flagReason: "IMPLAUSIBLE_WPM",
    });

    let [stats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-flagged-zero"));
    expect(stats?.gamesPlayed).toBe(1);
    expect(stats?.cleanGamesPlayed).toBe(0);
    expect(stats?.avgWpmTenths).toBe(0);

    // 2. Clean 100.0 WPM (1000) sprint -> avgWpmTenths must be 1000 (not diluted to 500)
    await settleMatchResult(db, {
      matchId: "m-clean-1000-2",
      userId: "user-flagged-zero",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 1000,
      grossWpmTenths: 1020,
      accuracyBps: 9800,
      durationMs: 18_000,
      wordsTyped: 30,
      flagged: false,
    });

    [stats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-flagged-zero"));
    expect(stats?.gamesPlayed).toBe(2);
    expect(stats?.cleanGamesPlayed).toBe(1);
    expect(stats?.avgWpmTenths).toBe(1000);

    // 3. Subsequent clean 80.0 WPM (800) sprint -> running average over 2 clean games = 900
    await settleMatchResult(db, {
      matchId: "m-clean-800-3",
      userId: "user-flagged-zero",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 800,
      grossWpmTenths: 820,
      accuracyBps: 9700,
      durationMs: 22_500,
      wordsTyped: 30,
      flagged: false,
    });

    [stats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-flagged-zero"));
    expect(stats?.gamesPlayed).toBe(3);
    expect(stats?.cleanGamesPlayed).toBe(2);
    expect(stats?.avgWpmTenths).toBe(900);
  });

  it("increments multiplayer_wins ONLY for public ranked unflagged 1st-place multiplayer matches (never private rooms)", async () => {
    // Private room 1st place -> updates multiplayer leaderboard, does NOT increment multiplayer_wins
    await settleMatchResult(db, {
      matchId: "mp-private-1st",
      userId: "user-1",
      mode: "multiplayer",
      roomType: "private",
      difficulty: "hard",
      isRanked: true,
      wpmTenths: 980,
      grossWpmTenths: 1000,
      accuracyBps: 9800,
      durationMs: 36_000,
      wordsTyped: 60,
      placement: 1,
      playerCount: 3,
    });

    // Public room 2nd place -> does NOT increment multiplayer_wins
    await settleMatchResult(db, {
      matchId: "mp-public-2nd",
      userId: "user-1",
      mode: "multiplayer",
      roomType: "public",
      difficulty: "hard",
      isRanked: true,
      wpmTenths: 910,
      grossWpmTenths: 940,
      accuracyBps: 9700,
      durationMs: 38_000,
      wordsTyped: 60,
      placement: 2,
      playerCount: 4,
    });

    // Public room unranked (e.g. Pacer Bot) 1st place -> does NOT increment multiplayer_wins
    await settleMatchResult(db, {
      matchId: "mp-public-unranked-1st",
      userId: "user-1",
      mode: "multiplayer",
      roomType: "public",
      difficulty: "hard",
      isRanked: false,
      wpmTenths: 1040,
      grossWpmTenths: 1060,
      accuracyBps: 9900,
      durationMs: 34_000,
      wordsTyped: 60,
      placement: 1,
      playerCount: 2,
    });

    // Solo single-player 1st place -> does NOT increment multiplayer_wins
    await settleMatchResult(db, {
      matchId: "sp-solo-1st",
      userId: "user-1",
      mode: "single",
      roomType: "solo",
      difficulty: "hard",
      isRanked: true,
      wpmTenths: 990,
      grossWpmTenths: 1010,
      accuracyBps: 9850,
      durationMs: 35_000,
      wordsTyped: 60,
      placement: 1,
      playerCount: 1,
    });

    let [stats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-1"));
    expect(stats?.multiplayerWins).toBe(0);

    // Public room ranked unflagged 1st place -> DOES increment multiplayer_wins
    await settleMatchResult(db, {
      matchId: "mp-public-ranked-1st",
      userId: "user-1",
      mode: "multiplayer",
      roomType: "public",
      difficulty: "hard",
      isRanked: true,
      wpmTenths: 1020,
      grossWpmTenths: 1050,
      accuracyBps: 9900,
      durationMs: 35_000,
      wordsTyped: 60,
      placement: 1,
      playerCount: 5,
    });

    [stats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-1"));
    expect(stats?.gamesPlayed).toBe(5);
    expect(stats?.multiplayerWins).toBe(1);

    const pbs = await db
      .select()
      .from(leaderboardEntries)
      .where(eq(leaderboardEntries.userId, "user-1"));
    expect(pbs).toHaveLength(2); // (hard, multiplayer) and (hard, single)
  });

  it("is idempotent on duplicate matchId and never double-increments user_stats", async () => {
    const payload = {
      matchId: "m-idempotent",
      userId: "user-1",
      mode: "multiplayer" as const,
      roomType: "public" as const,
      difficulty: "easy" as const,
      isRanked: true,
      wpmTenths: 1000,
      grossWpmTenths: 1020,
      accuracyBps: 9800,
      durationMs: 18_000,
      wordsTyped: 30,
      placement: 1,
      playerCount: 4,
    };

    const first = await settleMatchResult(db, payload);
    const duplicate = await settleMatchResult(db, payload);

    expect(first.alreadySettled).toBe(false);
    expect(first.isNewPersonalBest).toBe(true);

    expect(duplicate.alreadySettled).toBe(true);
    expect(duplicate.isNewPersonalBest).toBe(false);
    expect(duplicate.matchId).toBe("m-idempotent");

    const [stats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-1"));
    expect(stats?.gamesPlayed).toBe(1);
    expect(stats?.multiplayerWins).toBe(1);
    expect(stats?.totalWordsTyped).toBe(30);

    const matches = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.userId, "user-1"));
    expect(matches).toHaveLength(1);
  });

  it("enforces bounded storage across 30 matches and all 6 (difficulty, mode) buckets (Review Focus #4)", async () => {
    const buckets: Array<{ difficulty: Difficulty; mode: MatchMode }> = [
      { difficulty: "easy", mode: "single" },
      { difficulty: "medium", mode: "single" },
      { difficulty: "hard", mode: "single" },
      { difficulty: "easy", mode: "multiplayer" },
      { difficulty: "medium", mode: "multiplayer" },
      { difficulty: "hard", mode: "multiplayer" },
    ];

    const baseTime = new Date("2026-12-05T12:00:00.000Z").getTime();

    for (let i = 1; i <= 30; i += 1) {
      const bucket = buckets[(i - 1) % buckets.length]!;
      const matchId = `match-${String(i).padStart(2, "0")}`;
      await settleMatchResult(db, {
        matchId,
        userId: "user-1",
        mode: bucket.mode,
        roomType: bucket.mode === "single" ? "solo" : "public",
        difficulty: bucket.difficulty,
        isRanked: true,
        wpmTenths: 700 + i * 10,
        grossWpmTenths: 720 + i * 10,
        accuracyBps: 9600,
        durationMs: 20_000,
        wordsTyped: 30,
        placement: bucket.mode === "multiplayer" ? 1 : null,
        playerCount: bucket.mode === "multiplayer" ? 3 : 1,
        achievedAt: new Date(baseTime + i * 1_000),
      });
    }

    const storedMatches = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.userId, "user-1"));
    expect(storedMatches).toHaveLength(MAX_RECENT_MATCHES_PER_USER);
    expect(storedMatches).toHaveLength(25);

    const storedIds = new Set(storedMatches.map((m) => m.id));
    // Oldest 5 matches (01..05) must have been pruned
    for (let i = 1; i <= 5; i += 1) {
      expect(storedIds.has(`match-${String(i).padStart(2, "0")}`)).toBe(false);
    }
    // Newest 25 matches (06..30) must be kept
    for (let i = 6; i <= 30; i += 1) {
      expect(storedIds.has(`match-${String(i).padStart(2, "0")}`)).toBe(true);
    }

    const storedPbs = await db
      .select()
      .from(leaderboardEntries)
      .where(eq(leaderboardEntries.userId, "user-1"));
    expect(storedPbs.length).toBeLessThanOrEqual(6);
    expect(storedPbs).toHaveLength(6);

    const [stats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-1"));
    expect(stats?.gamesPlayed).toBe(30);
  });

  it("serializes concurrent overlapping settlements at 25 rows so recent_matches stays strictly 25", async () => {
    const baseTime = new Date("2026-12-05T13:00:00.000Z").getTime();

    // Seed user-1 to the exact 25-row retention cap
    for (let i = 1; i <= MAX_RECENT_MATCHES_PER_USER; i += 1) {
      await settleMatchResult(db, {
        matchId: `seed-${String(i).padStart(2, "0")}`,
        userId: "user-1",
        mode: "single",
        roomType: "solo",
        difficulty: "easy",
        isRanked: true,
        wpmTenths: 800 + i,
        grossWpmTenths: 820 + i,
        accuracyBps: 9700,
        durationMs: 20_000,
        wordsTyped: 30,
        achievedAt: new Date(baseTime + i * 1_000),
      });
    }

    const beforeMatches = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.userId, "user-1"));
    expect(beforeMatches).toHaveLength(MAX_RECENT_MATCHES_PER_USER);

    // Launch 5 overlapping/concurrent settlements simultaneously
    const concurrentResults = await Promise.all(
      [26, 27, 28, 29, 30].map((idx) =>
        settleMatchResult(db, {
          matchId: `concurrent-${idx}`,
          userId: "user-1",
          mode: "single",
          roomType: "solo",
          difficulty: "easy",
          isRanked: true,
          wpmTenths: 900 + idx,
          grossWpmTenths: 920 + idx,
          accuracyBps: 9800,
          durationMs: 18_000,
          wordsTyped: 30,
          achievedAt: new Date(baseTime + idx * 1_000),
        }),
      ),
    );

    expect(concurrentResults.every((r) => !r.alreadySettled)).toBe(true);

    const afterMatches = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.userId, "user-1"));
    expect(afterMatches).toHaveLength(MAX_RECENT_MATCHES_PER_USER);
    expect(afterMatches).toHaveLength(25);

    const retainedIds = new Set(afterMatches.map((m) => m.id));
    for (const idx of [26, 27, 28, 29, 30]) {
      expect(retainedIds.has(`concurrent-${idx}`)).toBe(true);
    }
    for (let i = 1; i <= 5; i += 1) {
      expect(retainedIds.has(`seed-${String(i).padStart(2, "0")}`)).toBe(false);
    }

    const [stats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-1"));
    expect(stats?.gamesPlayed).toBe(30);
  });

  it("getLeaderboard orders by best_wpm_tenths DESC, achieved_at ASC and computes rank/entry even outside limit", async () => {
    await seedUser(db, { id: "user-2", displayName: "Bob" });
    await seedUser(db, { id: "user-3", displayName: "Cara" });
    await seedUser(db, { id: "user-4", displayName: "Dan" });
    await seedUser(db, { id: "user-5", displayName: "Eve" });

    // user-2: 120.0 WPM (rank 1)
    await settleMatchResult(db, {
      matchId: "lb-1",
      userId: "user-2",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 1200,
      grossWpmTenths: 1220,
      accuracyBps: 9900,
      durationMs: 15_000,
      wordsTyped: 30,
      achievedAt: new Date("2026-12-05T10:00:00.000Z"),
    });

    // user-3 and user-1 tied at 110.0 WPM, user-3 achieved EARLIER -> user-3 rank 2, user-1 rank 3
    await settleMatchResult(db, {
      matchId: "lb-2",
      userId: "user-3",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 1100,
      grossWpmTenths: 1110,
      accuracyBps: 9700,
      durationMs: 16_000,
      wordsTyped: 30,
      achievedAt: new Date("2026-12-05T09:00:00.000Z"),
    });

    await settleMatchResult(db, {
      matchId: "lb-3",
      userId: "user-1",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 1100,
      grossWpmTenths: 1120,
      accuracyBps: 9800,
      durationMs: 16_000,
      wordsTyped: 30,
      achievedAt: new Date("2026-12-05T11:00:00.000Z"),
    });

    // user-4: 95.0 WPM (rank 4)
    await settleMatchResult(db, {
      matchId: "lb-4",
      userId: "user-4",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 950,
      grossWpmTenths: 970,
      accuracyBps: 9600,
      durationMs: 19_000,
      wordsTyped: 30,
      achievedAt: new Date("2026-12-05T08:00:00.000Z"),
    });

    // user-5: different difficulty (medium) -> must NOT affect easy single leaderboard
    await settleMatchResult(db, {
      matchId: "lb-5",
      userId: "user-5",
      mode: "single",
      roomType: "solo",
      difficulty: "medium",
      isRanked: true,
      wpmTenths: 1400,
      grossWpmTenths: 1420,
      accuracyBps: 9900,
      durationMs: 19_000,
      wordsTyped: 45,
      achievedAt: new Date("2026-12-05T08:00:00.000Z"),
    });

    // Query with limit: 2 while currentUserId is user-4 (rank 4, outside limit!)
    const board = await getLeaderboard(db, {
      difficulty: "easy",
      mode: "single",
      limit: 2,
      currentUserId: "user-4",
    });

    expect(() => LeaderboardResponseSchema.parse(board)).not.toThrow();
    expect(board.difficulty).toBe("easy");
    expect(board.mode).toBe("single");
    expect(board.totalPlayers).toBe(4);
    expect(board.entries).toHaveLength(2);
    expect(board.entries[0]?.userId).toBe("user-2");
    expect(board.entries[0]?.rank).toBe(1);
    expect(board.entries[1]?.userId).toBe("user-3");
    expect(board.entries[1]?.rank).toBe(2);

    expect(board.currentUserRank).toBe(4);
    expect(board.currentUserEntry).toMatchObject({
      rank: 4,
      userId: "user-4",
      displayName: "Dan",
      bestWpmTenths: 950,
      accuracyBps: 9600,
    });

    // Verify tie-breaking explicitly with limit: 10 and user-1 (rank 3)
    const fullBoard = await getLeaderboard(db, {
      difficulty: "easy",
      mode: "single",
      limit: 10,
      currentUserId: "user-1",
    });
    expect(fullBoard.entries.map((e) => e.userId)).toEqual([
      "user-2",
      "user-3",
      "user-1",
      "user-4",
    ]);
    expect(fullBoard.currentUserRank).toBe(3);
    expect(fullBoard.currentUserEntry?.userId).toBe("user-1");

    // User without entry in this bucket
    const unrankedBoard = await getLeaderboard(db, {
      difficulty: "easy",
      mode: "single",
      limit: 10,
      currentUserId: "user-5",
    });
    expect(unrankedBoard.currentUserRank).toBeNull();
    expect(unrankedBoard.currentUserEntry).toBeNull();
  });

  it("getUserProfile returns null for missing user and full profile for existing user", async () => {
    const missing = await getUserProfile(db, "does-not-exist");
    expect(missing).toBeNull();

    // Fresh user with no matches yet
    const emptyProfile = await getUserProfile(db, "user-1");
    expect(emptyProfile).not.toBeNull();
    expect(() => ProfileResponseSchema.parse(emptyProfile)).not.toThrow();
    expect(emptyProfile?.stats).toEqual({
      gamesPlayed: 0,
      multiplayerWins: 0,
      totalWordsTyped: 0,
      avgWpmTenths: 0,
    });
    expect(emptyProfile?.personalBests).toEqual([]);
    expect(emptyProfile?.recentMatches).toEqual([]);

    // Settle two matches and verify full profile payload
    await settleMatchResult(db, {
      matchId: "prof-1",
      userId: "user-1",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 900,
      grossWpmTenths: 920,
      accuracyBps: 9800,
      durationMs: 20_000,
      wordsTyped: 30,
      achievedAt: new Date("2026-12-05T10:00:00.000Z"),
    });

    await settleMatchResult(db, {
      matchId: "prof-2",
      userId: "user-1",
      mode: "multiplayer",
      roomType: "public",
      difficulty: "medium",
      isRanked: true,
      wpmTenths: 1000,
      grossWpmTenths: 1020,
      accuracyBps: 9900,
      durationMs: 27_000,
      wordsTyped: 45,
      placement: 1,
      playerCount: 4,
      achievedAt: new Date("2026-12-05T11:00:00.000Z"),
    });

    const profile = await getUserProfile(db, "user-1");
    expect(profile).not.toBeNull();
    expect(() => ProfileResponseSchema.parse(profile)).not.toThrow();
    expect(profile?.user).toEqual({
      id: "user-1",
      email: "alice@example.com",
      displayName: "Alice",
      image: null,
      plan: "free",
      role: "user",
      badge: null,
      profilePublic: true,
    });
    expect(profile?.stats).toEqual({
      gamesPlayed: 2,
      multiplayerWins: 1,
      totalWordsTyped: 75,
      avgWpmTenths: 950,
    });
    expect(profile?.personalBests).toHaveLength(2);
    expect(profile?.recentMatches).toHaveLength(2);
    // Most recent match comes first
    expect(profile?.recentMatches[0]?.id).toBe("prof-2");
    expect(profile?.recentMatches[1]?.id).toBe("prof-1");
  });

  it("getLeaderboard and getUserProfile fall back to Player (never email) when user names are blank", async () => {
    await db.insert(users).values({
      id: "user-blank-name",
      name: "   ",
      email: "secret-email@example.com",
      displayName: "",
      image: null,
      plan: "free",
    });

    await settleMatchResult(db, {
      matchId: "blank-name-1",
      userId: "user-blank-name",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 1000,
      grossWpmTenths: 1020,
      accuracyBps: 9800,
      durationMs: 18_000,
      wordsTyped: 30,
    });

    const board = await getLeaderboard(db, {
      difficulty: "easy",
      mode: "single",
      limit: 10,
      currentUserId: "user-blank-name",
    });
    expect(board.entries[0]?.displayName).toBe("Player");
    expect(board.currentUserEntry?.displayName).toBe("Player");

    const profile = await getUserProfile(db, "user-blank-name");
    expect(profile?.user.displayName).toBe("Player");
  });

  it("0004 migration backfills clean_games_played for existing clean rows while keeping flagged-only rows at 0", async () => {
    const pre0004Client = new PGlite();
    try {
      const sqlFiles = readdirSync(DRIZZLE_DIR)
        .filter((file) => file.endsWith(".sql"))
        .sort();
      const pre0004Files = sqlFiles.filter((file) => !file.startsWith("0004_"));
      const migration0004 = sqlFiles.find((file) => file.startsWith("0004_"));
      expect(migration0004).toBeDefined();

      for (const file of pre0004Files) {
        const sqlText = readFileSync(path.join(DRIZZLE_DIR, file), "utf8");
        for (const stmt of sqlText
          .split("--> statement-breakpoint")
          .map((s) => s.trim())
          .filter(Boolean)) {
          await pre0004Client.exec(stmt);
        }
      }

      await pre0004Client.exec(`
        INSERT INTO users (id, name, email) VALUES
          ('u-clean', 'Clean', 'clean@example.com'),
          ('u-flagged', 'Flagged', 'flagged@example.com');
        INSERT INTO user_stats (user_id, games_played, total_words_typed, avg_wpm_tenths) VALUES
          ('u-clean', 3, 90, 900),
          ('u-flagged', 2, 0, 0);
      `);

      const sql0004 = readFileSync(
        path.join(DRIZZLE_DIR, migration0004!),
        "utf8",
      );
      for (const stmt of sql0004
        .split("--> statement-breakpoint")
        .map((s) => s.trim())
        .filter(Boolean)) {
        await pre0004Client.exec(stmt);
      }

      const pre0004Db = drizzle(pre0004Client, {
        schema,
      }) as unknown as AppDatabase;
      const [cleanRow] = await pre0004Db
        .select()
        .from(userStats)
        .where(eq(userStats.userId, "u-clean"));
      const [flaggedRow] = await pre0004Db
        .select()
        .from(userStats)
        .where(eq(userStats.userId, "u-flagged"));
      expect(cleanRow?.cleanGamesPlayed).toBe(3);
      expect(flaggedRow?.cleanGamesPlayed).toBe(0);
    } finally {
      await pre0004Client.close();
    }
  });
});
