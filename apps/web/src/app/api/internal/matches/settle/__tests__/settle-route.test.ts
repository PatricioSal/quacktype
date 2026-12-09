// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import {
  InternalSettlementResponseSchema,
  MAX_PLAUSIBLE_WPM_TENTHS,
  buildSignedSettlementRequest,
  signSettlementPayload,
  type InternalSettlementRequest,
} from "@typing-game/shared";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppDatabase } from "@/db";
import {
  leaderboardEntries,
  recentMatches,
  schema,
  userStats,
  users,
} from "@/db/schema";
import {
  getInternalSettlementSecret,
  handleMultiplayerSettlement,
} from "@/lib/multiplayer-settlement-service";
import { POST as settleRoutePost } from "../route";

let activeRouteDb: AppDatabase | null = null;

vi.mock("@/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/db")>();
  return {
    ...actual,
    hasDatabaseUrl: () => activeRouteDb !== null,
    getDb: () => {
      if (!activeRouteDb) {
        throw new Error("Test DB is not initialized");
      }
      return activeRouteDb;
    },
  };
});

const DRIZZLE_DIR = path.resolve(
  import.meta.dirname,
  "../../../../../../../drizzle",
);
const TEST_SECRET = "test-internal-settlement-secret-32-chars";
const BASE_NOW_MS = 1_765_000_000_000;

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
): Promise<void> {
  await db.insert(users).values({
    id: user.id,
    name: user.displayName,
    email: user.email,
    displayName: user.displayName,
    image: null,
    plan: "free",
  });
}

function makePayload(
  overrides: Partial<InternalSettlementRequest> = {},
): InternalSettlementRequest {
  return {
    matchId: "match-001",
    roomType: "public",
    difficulty: "easy",
    humanPlayerCount: 2,
    pacerBotEnabled: false,
    results: [
      {
        userId: "user-alice",
        wpmTenths: 1050,
        grossWpmTenths: 1080,
        accuracyBps: 9850,
        durationMs: 17_142,
        wordsTyped: 30,
        placement: 1,
        telemetrySummary: {
          meanIkiMs: 112,
          stdDevIkiMs: 24,
          pasteBlockedCount: 0,
        },
      },
      {
        userId: "user-bob",
        wpmTenths: 920,
        grossWpmTenths: 950,
        accuracyBps: 9700,
        durationMs: 19_565,
        wordsTyped: 30,
        placement: 2,
        telemetrySummary: {
          meanIkiMs: 128,
          stdDevIkiMs: 31,
          pasteBlockedCount: 0,
        },
      },
    ],
    ...overrides,
  };
}

describe("getInternalSettlementSecret", () => {
  it("returns trimmed INTERNAL_SETTLEMENT_SECRET when set and null when missing or blank without falling back", () => {
    expect(
      getInternalSettlementSecret({
        INTERNAL_SETTLEMENT_SECRET: "  settlement-secret-value  ",
      }),
    ).toBe("settlement-secret-value");

    expect(
      getInternalSettlementSecret({
        INTERNAL_SETTLEMENT_SECRET: "   ",
        BETTER_AUTH_SECRET: "better-auth-secret",
        REALTIME_JWT_SECRET: "realtime-secret",
      }),
    ).toBeNull();

    expect(
      getInternalSettlementSecret({
        BETTER_AUTH_SECRET: "better-auth-secret",
      }),
    ).toBeNull();

    expect(getInternalSettlementSecret({})).toBeNull();

    expect(
      getInternalSettlementSecret({
        NODE_ENV: "production",
        INTERNAL_SETTLEMENT_SECRET: "short-secret-31-chars-123456789",
      }),
    ).toBeNull();
    expect(
      getInternalSettlementSecret({
        NODE_ENV: "production",
        INTERNAL_SETTLEMENT_SECRET: "a".repeat(32),
      }),
    ).toBe("a".repeat(32));
  });
});

describe("Internal multiplayer settlement service (PGlite real Postgres)", () => {
  let client: PGlite;
  let db: AppDatabase;

  beforeEach(async () => {
    const setup = await createTestDb();
    client = setup.client;
    db = setup.db;
    await seedUser(db, {
      id: "user-alice",
      displayName: "Alice",
      email: "alice@example.com",
    });
    await seedUser(db, {
      id: "user-bob",
      displayName: "Bob",
      email: "bob@example.com",
    });
  });

  afterEach(async () => {
    await client.close();
  });

  it("returns 503 SETTLEMENT_NOT_CONFIGURED when secret is missing and 503 DATABASE_NOT_CONFIGURED when db is missing", async () => {
    const rawBody = JSON.stringify(makePayload());
    const signed = await signSettlementPayload(
      rawBody,
      TEST_SECRET,
      BASE_NOW_MS,
    );

    for (const secret of [null, undefined, "", "   "]) {
      const noSecretRes = await handleMultiplayerSettlement(
        {
          rawBody,
          timestampHeader: signed.timestamp,
          signatureHeader: signed.signature,
        },
        {
          db,
          settlementSecret: secret,
          nowMs: BASE_NOW_MS,
        },
      );
      expect(noSecretRes).toEqual({
        status: 503,
        body: { error: "SETTLEMENT_NOT_CONFIGURED" },
      });
    }

    const noDbRes = await handleMultiplayerSettlement(
      {
        rawBody,
        timestampHeader: signed.timestamp,
        signatureHeader: signed.signature,
      },
      {
        db: null,
        settlementSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS,
      },
    );
    expect(noDbRes).toEqual({
      status: 503,
      body: { error: "DATABASE_NOT_CONFIGURED" },
    });
  });

  it("returns 401 and writes zero DB rows on missing/invalid HMAC signature or timestamp outside ±60_000 ms", async () => {
    const rawBody = JSON.stringify(makePayload());
    const signed = await signSettlementPayload(
      rawBody,
      TEST_SECRET,
      BASE_NOW_MS,
    );

    const invalidCases: Array<{
      timestampHeader: string | null;
      signatureHeader: string | null;
      nowMs: number;
      body?: string;
    }> = [
      {
        timestampHeader: null,
        signatureHeader: signed.signature,
        nowMs: BASE_NOW_MS,
      },
      {
        timestampHeader: signed.timestamp,
        signatureHeader: null,
        nowMs: BASE_NOW_MS,
      },
      {
        timestampHeader: signed.timestamp,
        signatureHeader: "sha256=" + "0".repeat(64),
        nowMs: BASE_NOW_MS,
      },
      {
        timestampHeader: signed.timestamp,
        signatureHeader: signed.signature,
        nowMs: BASE_NOW_MS,
        body: `${rawBody} `,
      },
      {
        timestampHeader: signed.timestamp,
        signatureHeader: signed.signature,
        nowMs: BASE_NOW_MS + 61_000,
      },
      {
        timestampHeader: signed.timestamp,
        signatureHeader: signed.signature,
        nowMs: BASE_NOW_MS - 61_000,
      },
    ];

    for (const c of invalidCases) {
      const res = await handleMultiplayerSettlement(
        {
          rawBody: c.body ?? rawBody,
          timestampHeader: c.timestampHeader,
          signatureHeader: c.signatureHeader,
        },
        {
          db,
          settlementSecret: TEST_SECRET,
          nowMs: c.nowMs,
        },
      );
      expect(res.status).toBe(401);
    }

    expect(await db.select().from(recentMatches)).toHaveLength(0);
    expect(await db.select().from(userStats)).toHaveLength(0);
    expect(await db.select().from(leaderboardEntries)).toHaveLength(0);
  });

  it("returns 400 and writes zero DB rows on invalid JSON or schema-invalid payload after valid HMAC", async () => {
    const invalidJsonBody = "{ not valid json";
    const signedBadJson = await signSettlementPayload(
      invalidJsonBody,
      TEST_SECRET,
      BASE_NOW_MS,
    );

    const badJsonRes = await handleMultiplayerSettlement(
      {
        rawBody: invalidJsonBody,
        timestampHeader: signedBadJson.timestamp,
        signatureHeader: signedBadJson.signature,
      },
      {
        db,
        settlementSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS,
      },
    );
    expect(badJsonRes.status).toBe(400);

    const invalidSchemaBody = JSON.stringify({
      matchId: "",
      roomType: "public",
      difficulty: "nightmare",
      humanPlayerCount: 0,
      pacerBotEnabled: false,
      results: [],
    });
    const signedBadSchema = await signSettlementPayload(
      invalidSchemaBody,
      TEST_SECRET,
      BASE_NOW_MS,
    );

    const badSchemaRes = await handleMultiplayerSettlement(
      {
        rawBody: invalidSchemaBody,
        timestampHeader: signedBadSchema.timestamp,
        signatureHeader: signedBadSchema.signature,
      },
      {
        db,
        settlementSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS,
      },
    );
    expect(badSchemaRes.status).toBe(400);

    expect(await db.select().from(recentMatches)).toHaveLength(0);
    expect(await db.select().from(userStats)).toHaveLength(0);
    expect(await db.select().from(leaderboardEntries)).toHaveLength(0);
  });

  it("settles valid signed public 2-human match: placement 1 increments multiplayerWins and upserts PB, placement 2 upserts PB without incrementing multiplayerWins", async () => {
    const payload = makePayload({
      matchId: "mp-public-1",
      roomType: "public",
      difficulty: "medium",
      humanPlayerCount: 2,
      pacerBotEnabled: false,
    });
    const rawBody = JSON.stringify(payload);
    const signed = await signSettlementPayload(
      rawBody,
      TEST_SECRET,
      BASE_NOW_MS,
    );

    const res = await handleMultiplayerSettlement(
      {
        rawBody,
        timestampHeader: signed.timestamp,
        signatureHeader: signed.signature,
      },
      {
        db,
        settlementSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 1000,
      },
    );

    expect(res.status).toBe(200);
    if (res.status !== 200) throw new Error("Expected 200");

    const parsed = InternalSettlementResponseSchema.parse(res.body);
    expect(parsed).toEqual({
      matchId: "mp-public-1",
      settledCount: 2,
      results: [
        {
          userId: "user-alice",
          settled: true,
          alreadySettled: false,
          isNewPersonalBest: true,
          isRanked: true,
          flagged: false,
          skippedReason: null,
        },
        {
          userId: "user-bob",
          settled: true,
          alreadySettled: false,
          isNewPersonalBest: true,
          isRanked: true,
          flagged: false,
          skippedReason: null,
        },
      ],
    });

    const aliceMatches = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.userId, "user-alice"));
    expect(aliceMatches).toHaveLength(1);
    expect(aliceMatches[0]?.id).toBe("mp-public-1:user-alice");
    expect(aliceMatches[0]?.mode).toBe("multiplayer");
    expect(aliceMatches[0]?.roomType).toBe("public");
    expect(aliceMatches[0]?.isRanked).toBe(true);
    expect(aliceMatches[0]?.placement).toBe(1);

    const bobMatches = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.userId, "user-bob"));
    expect(bobMatches).toHaveLength(1);
    expect(bobMatches[0]?.id).toBe("mp-public-1:user-bob");
    expect(bobMatches[0]?.placement).toBe(2);

    const [aliceStats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-alice"));
    expect(aliceStats?.gamesPlayed).toBe(1);
    expect(aliceStats?.multiplayerWins).toBe(1);

    const [bobStats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-bob"));
    expect(bobStats?.gamesPlayed).toBe(1);
    expect(bobStats?.multiplayerWins).toBe(0);

    const pbs = await db.select().from(leaderboardEntries);
    expect(pbs).toHaveLength(2);
    expect(pbs.every((e) => e.mode === "multiplayer")).toBe(true);
    expect(pbs.every((e) => e.difficulty === "medium")).toBe(true);
  });

  it("settles valid signed private 2-human match (1 guest + 1 signed-in user) as ranked PB without incrementing multiplayerWins", async () => {
    const payload = makePayload({
      matchId: "mp-private-1",
      roomType: "private",
      difficulty: "hard",
      humanPlayerCount: 2,
      pacerBotEnabled: false,
      results: [
        {
          userId: "user-alice",
          wpmTenths: 1120,
          grossWpmTenths: 1150,
          accuracyBps: 9900,
          durationMs: 24_000,
          wordsTyped: 45,
          placement: 1,
        },
      ],
    });
    const rawBody = JSON.stringify(payload);
    const signed = await signSettlementPayload(
      rawBody,
      TEST_SECRET,
      BASE_NOW_MS,
    );

    const res = await handleMultiplayerSettlement(
      {
        rawBody,
        timestampHeader: signed.timestamp,
        signatureHeader: signed.signature,
      },
      {
        db,
        settlementSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS,
      },
    );

    expect(res.status).toBe(200);
    if (res.status !== 200) throw new Error("Expected 200");

    expect(res.body.settledCount).toBe(1);
    expect(res.body.results[0]).toMatchObject({
      userId: "user-alice",
      settled: true,
      alreadySettled: false,
      isNewPersonalBest: true,
      isRanked: true,
      flagged: false,
    });

    const [aliceStats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-alice"));
    expect(aliceStats?.gamesPlayed).toBe(1);
    expect(aliceStats?.multiplayerWins).toBe(0);

    const pbs = await db
      .select()
      .from(leaderboardEntries)
      .where(eq(leaderboardEntries.userId, "user-alice"));
    expect(pbs).toHaveLength(1);
    expect(pbs[0]?.mode).toBe("multiplayer");
    expect(pbs[0]?.difficulty).toBe("hard");
    expect(pbs[0]?.bestWpmTenths).toBe(1120);
  });

  it("settles unranked solo Pacer Bot match into recent_matches and gamesPlayed while skipping leaderboard_entries and multiplayerWins", async () => {
    const payload = makePayload({
      matchId: "mp-pacer-1",
      roomType: "public",
      difficulty: "easy",
      humanPlayerCount: 1,
      pacerBotEnabled: true,
      results: [
        {
          userId: "user-alice",
          wpmTenths: 980,
          grossWpmTenths: 1000,
          accuracyBps: 9800,
          durationMs: 18_000,
          wordsTyped: 30,
          placement: 1,
        },
      ],
    });
    const rawBody = JSON.stringify(payload);
    const signed = await signSettlementPayload(
      rawBody,
      TEST_SECRET,
      BASE_NOW_MS,
    );

    const res = await handleMultiplayerSettlement(
      {
        rawBody,
        timestampHeader: signed.timestamp,
        signatureHeader: signed.signature,
      },
      {
        db,
        settlementSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS,
      },
    );

    expect(res.status).toBe(200);
    if (res.status !== 200) throw new Error("Expected 200");

    expect(res.body.results[0]).toMatchObject({
      userId: "user-alice",
      settled: true,
      alreadySettled: false,
      isNewPersonalBest: false,
      isRanked: false,
      flagged: false,
    });

    const matches = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.userId, "user-alice"));
    expect(matches).toHaveLength(1);
    expect(matches[0]?.isRanked).toBe(false);

    const [stats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-alice"));
    expect(stats?.gamesPlayed).toBe(1);
    expect(stats?.multiplayerWins).toBe(0);

    const pbs = await db.select().from(leaderboardEntries);
    expect(pbs).toHaveLength(0);
  });

  it("flags implausible scores (wpmTenths > 2600) with IMPLAUSIBLE_WPM, marks unranked, and skips leaderboard_entries and multiplayerWins", async () => {
    const payload = makePayload({
      matchId: "mp-implausible-1",
      roomType: "public",
      difficulty: "easy",
      humanPlayerCount: 2,
      pacerBotEnabled: false,
      results: [
        {
          userId: "user-alice",
          wpmTenths: MAX_PLAUSIBLE_WPM_TENTHS + 1,
          grossWpmTenths: 2800,
          accuracyBps: 10_000,
          durationMs: 6_500,
          wordsTyped: 30,
          placement: 1,
        },
        {
          userId: "user-bob",
          wpmTenths: MAX_PLAUSIBLE_WPM_TENTHS,
          grossWpmTenths: 2620,
          accuracyBps: 9900,
          durationMs: 6_923,
          wordsTyped: 30,
          placement: 2,
        },
      ],
    });
    const rawBody = JSON.stringify(payload);
    const signed = await signSettlementPayload(
      rawBody,
      TEST_SECRET,
      BASE_NOW_MS,
    );

    const res = await handleMultiplayerSettlement(
      {
        rawBody,
        timestampHeader: signed.timestamp,
        signatureHeader: signed.signature,
      },
      {
        db,
        settlementSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS,
      },
    );

    expect(res.status).toBe(200);
    if (res.status !== 200) throw new Error("Expected 200");

    expect(res.body.results[0]).toMatchObject({
      userId: "user-alice",
      settled: true,
      alreadySettled: false,
      isNewPersonalBest: false,
      isRanked: false,
      flagged: true,
    });
    expect(res.body.results[1]).toMatchObject({
      userId: "user-bob",
      settled: true,
      alreadySettled: false,
      isNewPersonalBest: true,
      isRanked: true,
      flagged: false,
    });

    const [aliceMatch] = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.id, "mp-implausible-1:user-alice"));
    expect(aliceMatch?.flagged).toBe(true);
    expect(aliceMatch?.flagReason).toBe("IMPLAUSIBLE_WPM");
    expect(aliceMatch?.isRanked).toBe(false);

    const [aliceStats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-alice"));
    expect(aliceStats?.gamesPlayed).toBe(1);
    expect(aliceStats?.multiplayerWins).toBe(0);

    const [bobMatch] = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.id, "mp-implausible-1:user-bob"));
    expect(bobMatch?.placement).toBe(1);

    const [bobStats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-bob"));
    expect(bobStats?.gamesPlayed).toBe(1);
    expect(bobStats?.multiplayerWins).toBe(1);

    const pbs = await db.select().from(leaderboardEntries);
    expect(pbs).toHaveLength(1);
    expect(pbs[0]?.userId).toBe("user-bob");
  });

  it("returns 200 with alreadySettled: true on duplicate matchId retry without double-incrementing stats", async () => {
    const payload = makePayload({ matchId: "mp-retry-1", roomType: "public" });
    const rawBody = JSON.stringify(payload);
    const signed = await signSettlementPayload(
      rawBody,
      TEST_SECRET,
      BASE_NOW_MS,
    );

    const first = await handleMultiplayerSettlement(
      {
        rawBody,
        timestampHeader: signed.timestamp,
        signatureHeader: signed.signature,
      },
      {
        db,
        settlementSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS,
      },
    );
    expect(first.status).toBe(200);

    const retrySigned = await signSettlementPayload(
      rawBody,
      TEST_SECRET,
      BASE_NOW_MS + 5_000,
    );
    const retry = await handleMultiplayerSettlement(
      {
        rawBody,
        timestampHeader: retrySigned.timestamp,
        signatureHeader: retrySigned.signature,
      },
      {
        db,
        settlementSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 5_000,
      },
    );

    expect(retry.status).toBe(200);
    if (retry.status !== 200) throw new Error("Expected 200");

    expect(retry.body.matchId).toBe("mp-retry-1");
    expect(retry.body.results).toEqual([
      {
        userId: "user-alice",
        settled: true,
        alreadySettled: true,
        isNewPersonalBest: false,
        isRanked: true,
        flagged: false,
        skippedReason: null,
      },
      {
        userId: "user-bob",
        settled: true,
        alreadySettled: true,
        isNewPersonalBest: false,
        isRanked: true,
        flagged: false,
        skippedReason: null,
      },
    ]);

    const [aliceStats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-alice"));
    expect(aliceStats?.gamesPlayed).toBe(1);
    expect(aliceStats?.multiplayerWins).toBe(1);

    const [bobStats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-bob"));
    expect(bobStats?.gamesPlayed).toBe(1);
    expect(bobStats?.multiplayerWins).toBe(0);
  });

  it("skips unknown/deleted userId cleanly while settling other valid users in the same batch", async () => {
    const payload = makePayload({
      matchId: "mp-partial-users-1",
      roomType: "public",
      humanPlayerCount: 2,
      pacerBotEnabled: false,
      results: [
        {
          userId: "user-deleted-ghost",
          wpmTenths: 1200,
          grossWpmTenths: 1220,
          accuracyBps: 9900,
          durationMs: 15_000,
          wordsTyped: 30,
          placement: 1,
        },
        {
          userId: "user-bob",
          wpmTenths: 950,
          grossWpmTenths: 980,
          accuracyBps: 9700,
          durationMs: 19_000,
          wordsTyped: 30,
          placement: 2,
        },
      ],
    });
    const rawBody = JSON.stringify(payload);
    const signed = await signSettlementPayload(
      rawBody,
      TEST_SECRET,
      BASE_NOW_MS,
    );

    const res = await handleMultiplayerSettlement(
      {
        rawBody,
        timestampHeader: signed.timestamp,
        signatureHeader: signed.signature,
      },
      {
        db,
        settlementSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS,
      },
    );

    expect(res.status).toBe(200);
    if (res.status !== 200) throw new Error("Expected 200");

    expect(InternalSettlementResponseSchema.parse(res.body)).toEqual({
      matchId: "mp-partial-users-1",
      settledCount: 1,
      results: [
        {
          userId: "user-deleted-ghost",
          settled: false,
          alreadySettled: false,
          isNewPersonalBest: false,
          isRanked: true,
          flagged: false,
          skippedReason: "USER_NOT_FOUND",
        },
        {
          userId: "user-bob",
          settled: true,
          alreadySettled: false,
          isNewPersonalBest: true,
          isRanked: true,
          flagged: false,
          skippedReason: null,
        },
      ],
    });

    const bobMatches = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.userId, "user-bob"));
    expect(bobMatches).toHaveLength(1);
    expect(bobMatches[0]?.id).toBe("mp-partial-users-1:user-bob");
  });

  it("sub-85% multiplayer finisher is recorded unranked, no PB, no win", async () => {
    const payload = makePayload({
      matchId: "mp-sub85-1",
      roomType: "public",
      difficulty: "medium",
      humanPlayerCount: 2,
      pacerBotEnabled: false,
      results: [
        {
          userId: "user-alice",
          wpmTenths: 1050,
          grossWpmTenths: 1200,
          accuracyBps: 8499,
          durationMs: 17_142,
          wordsTyped: 30,
          placement: 1,
        },
        {
          userId: "user-bob",
          wpmTenths: 920,
          grossWpmTenths: 950,
          accuracyBps: 9700,
          durationMs: 19_565,
          wordsTyped: 30,
          placement: 2,
        },
      ],
    });
    const rawBody = JSON.stringify(payload);
    const signed = await signSettlementPayload(
      rawBody,
      TEST_SECRET,
      BASE_NOW_MS,
    );

    const res = await handleMultiplayerSettlement(
      {
        rawBody,
        timestampHeader: signed.timestamp,
        signatureHeader: signed.signature,
      },
      {
        db,
        settlementSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS,
      },
    );

    expect(res.status).toBe(200);
    if (res.status !== 200) throw new Error("Expected 200");

    expect(res.body.results[0]).toEqual({
      userId: "user-alice",
      settled: true,
      alreadySettled: false,
      isNewPersonalBest: false,
      isRanked: false,
      flagged: false,
      skippedReason: null,
    });
    expect(res.body.results[1]).toEqual({
      userId: "user-bob",
      settled: true,
      alreadySettled: false,
      isNewPersonalBest: true,
      isRanked: true,
      flagged: false,
      skippedReason: null,
    });

    const [aliceMatch] = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.id, "mp-sub85-1:user-alice"));
    expect(aliceMatch?.isRanked).toBe(false);
    expect(aliceMatch?.flagged).toBe(false);

    const [aliceStats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-alice"));
    expect(aliceStats?.gamesPlayed).toBe(1);
    expect(aliceStats?.multiplayerWins).toBe(0);

    const alicePbs = await db
      .select()
      .from(leaderboardEntries)
      .where(eq(leaderboardEntries.userId, "user-alice"));
    expect(alicePbs).toHaveLength(0);

    const bobPbs = await db
      .select()
      .from(leaderboardEntries)
      .where(eq(leaderboardEntries.userId, "user-bob"));
    expect(bobPbs).toHaveLength(1);
    expect(bobPbs[0]?.bestWpmTenths).toBe(920);
  });
});

describe("POST /api/internal/matches/settle route handler", () => {
  let client: PGlite;
  let db: AppDatabase;
  const originalSecret = process.env.INTERNAL_SETTLEMENT_SECRET;

  beforeEach(async () => {
    const setup = await createTestDb();
    client = setup.client;
    db = setup.db;
    activeRouteDb = db;
    await seedUser(db, {
      id: "user-alice",
      displayName: "Alice",
      email: "alice@example.com",
    });
    await seedUser(db, {
      id: "user-bob",
      displayName: "Bob",
      email: "bob@example.com",
    });
    delete process.env.INTERNAL_SETTLEMENT_SECRET;
  });

  afterEach(async () => {
    activeRouteDb = null;
    await client.close();
    if (originalSecret === undefined) {
      delete process.env.INTERNAL_SETTLEMENT_SECRET;
    } else {
      process.env.INTERNAL_SETTLEMENT_SECRET = originalSecret;
    }
  });

  it("verifies HMAC over the exact raw request text (preserving formatting whitespace) end-to-end", async () => {
    process.env.INTERNAL_SETTLEMENT_SECRET = TEST_SECRET;

    // Pretty-printed JSON: re-serializing with JSON.stringify(JSON.parse(...)) would change bytes and fail HMAC
    const rawBody = JSON.stringify(
      makePayload({ matchId: "mp-route-e2e-1" }),
      null,
      2,
    );
    const { timestamp, signature } = await signSettlementPayload(
      rawBody,
      TEST_SECRET,
      Date.now(),
    );

    const req = new Request(
      "http://localhost:3000/api/internal/matches/settle",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Timestamp": timestamp,
          "X-Signature": signature,
        },
        body: rawBody,
      },
    );

    const res = await settleRoutePost(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");

    const json = await res.json();
    const parsed = InternalSettlementResponseSchema.parse(json);
    expect(parsed.matchId).toBe("mp-route-e2e-1");
    expect(parsed.settledCount).toBe(2);

    const [aliceStats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-alice"));
    expect(aliceStats?.multiplayerWins).toBe(1);
  });

  it("contract: buildSignedSettlementRequest passes through POST route handler to 200 with rows written", async () => {
    process.env.INTERNAL_SETTLEMENT_SECRET = TEST_SECRET;

    const payload = makePayload({
      matchId: "mp-contract-1",
      roomType: "public",
      difficulty: "hard",
    });
    const { body, headers } = await buildSignedSettlementRequest(
      payload,
      TEST_SECRET,
      Date.now(),
    );

    const res = await settleRoutePost(
      new Request("http://localhost:3000/api/internal/matches/settle", {
        method: "POST",
        headers,
        body,
      }),
    );

    expect(res.status).toBe(200);
    const parsed = InternalSettlementResponseSchema.parse(await res.json());
    expect(parsed.matchId).toBe("mp-contract-1");
    expect(parsed.settledCount).toBe(2);

    const matches = await db.select().from(recentMatches);
    expect(matches).toHaveLength(2);
    const pbs = await db.select().from(leaderboardEntries);
    expect(pbs).toHaveLength(2);
    const [aliceStats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, "user-alice"));
    expect(aliceStats?.gamesPlayed).toBe(1);
    expect(aliceStats?.multiplayerWins).toBe(1);
  });

  it("returns 503 when secret or DB is unconfigured, and 401 when signature is invalid", async () => {
    const rawBody = JSON.stringify(makePayload({ matchId: "mp-route-err" }));

    // Missing secret -> 503
    const noSecretRes = await settleRoutePost(
      new Request("http://localhost:3000/api/internal/matches/settle", {
        method: "POST",
        body: rawBody,
      }),
    );
    expect(noSecretRes.status).toBe(503);
    expect(await noSecretRes.json()).toEqual({
      error: "SETTLEMENT_NOT_CONFIGURED",
    });

    // Invalid signature -> 401
    process.env.INTERNAL_SETTLEMENT_SECRET = TEST_SECRET;
    const badSigRes = await settleRoutePost(
      new Request("http://localhost:3000/api/internal/matches/settle", {
        method: "POST",
        headers: {
          "X-Timestamp": String(Date.now()),
          "X-Signature": "sha256=" + "f".repeat(64),
        },
        body: rawBody,
      }),
    );
    expect(badSigRes.status).toBe(401);

    // Missing DB with valid signature -> 503
    activeRouteDb = null;
    const signed = await signSettlementPayload(
      rawBody,
      TEST_SECRET,
      Date.now(),
    );
    const noDbRes = await settleRoutePost(
      new Request("http://localhost:3000/api/internal/matches/settle", {
        method: "POST",
        headers: {
          "X-Timestamp": signed.timestamp,
          "X-Signature": signed.signature,
        },
        body: rawBody,
      }),
    );
    expect(noDbRes.status).toBe(503);
    expect(await noDbRes.json()).toEqual({
      error: "DATABASE_NOT_CONFIGURED",
    });
  });
});
