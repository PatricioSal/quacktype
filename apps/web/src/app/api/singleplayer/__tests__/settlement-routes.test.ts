// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import {
  SinglePlayerBeginResponseSchema,
  SinglePlayerBeginTokenPayloadSchema,
  SinglePlayerFinishResponseSchema,
  SinglePlayerStartResponseSchema,
  SinglePlayerTokenPayloadSchema,
  calculateMetrics,
  createSignedToken,
  generatePrompt,
  verifySignedToken,
} from "@typing-game/shared";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppDatabase } from "@/db";
import {
  leaderboardEntries,
  recentMatches,
  schema,
  userStats,
  users,
} from "@/db/schema";
import type { AuthenticatedUser } from "@/lib/session";
import {
  BEGIN_LATENCY_SLACK_MS,
  FINISH_AFTER_BEGIN_TTL_MS,
  SINGLEPLAYER_TOKEN_TTL_MS,
  getSinglePlayerSigningSecret,
  handleSinglePlayerBegin,
  handleSinglePlayerFinish,
  handleSinglePlayerStart,
} from "@/lib/singleplayer-service";
import { POST as startRoutePost } from "../start/route";
import { POST as beginRoutePost } from "../begin/route";
import { POST as finishRoutePost } from "../finish/route";

const DRIZZLE_DIR = path.resolve(import.meta.dirname, "../../../../../drizzle");
const TEST_SECRET = "test-singleplayer-signing-secret-32-chars-min";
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

describe("getSinglePlayerSigningSecret", () => {
  it("signing secret has no fallback", () => {
    expect(
      getSinglePlayerSigningSecret({
        SINGLEPLAYER_SIGNING_SECRET: "  primary-secret  ",
        BETTER_AUTH_SECRET: "fallback-secret",
      }),
    ).toBe("primary-secret");

    expect(
      getSinglePlayerSigningSecret({
        SINGLEPLAYER_SIGNING_SECRET: "   ",
        BETTER_AUTH_SECRET: "  fallback-secret  ",
        REALTIME_JWT_SECRET: "realtime-secret",
      }),
    ).toBeNull();

    expect(
      getSinglePlayerSigningSecret({
        BETTER_AUTH_SECRET: "better-auth-secret",
      }),
    ).toBeNull();

    expect(getSinglePlayerSigningSecret({})).toBeNull();

    expect(
      getSinglePlayerSigningSecret({
        NODE_ENV: "production",
        SINGLEPLAYER_SIGNING_SECRET: "short-secret-31-chars-123456789",
      }),
    ).toBeNull();
    expect(
      getSinglePlayerSigningSecret({
        NODE_ENV: "production",
        SINGLEPLAYER_SIGNING_SECRET: "c".repeat(32),
      }),
    ).toBe("c".repeat(32));
  });
});

describe("Single Player settlement API (PGlite real Postgres)", () => {
  let client: PGlite;
  let db: AppDatabase;
  let alice: AuthenticatedUser;
  let bob: AuthenticatedUser;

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
  });

  afterEach(async () => {
    await client.close();
  });

  it("returns 401 UNAUTHORIZED when unauthenticated on start, begin, and finish", async () => {
    const startRes = await handleSinglePlayerStart(
      { difficulty: "easy" },
      { session: null, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    expect(startRes).toEqual({
      status: 401,
      body: { error: "UNAUTHORIZED" },
    });

    const beginRes = await handleSinglePlayerBegin(
      { token: "anything" },
      { session: null, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    expect(beginRes).toEqual({
      status: 401,
      body: { error: "UNAUTHORIZED" },
    });

    const finishRes = await handleSinglePlayerFinish(
      {
        token: "anything",
        beginToken: "anything-begin",
        correctChars: 100,
        totalTypedChars: 100,
        correctKeystrokes: 100,
        totalKeystrokes: 100,
        clientDurationMs: 15_000,
      },
      { db, session: null, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    expect(finishRes).toEqual({
      status: 401,
      body: { error: "UNAUTHORIZED" },
    });
  });

  it("returns 401 UNAUTHORIZED from Next.js route handlers when unauthenticated", async () => {
    const originalDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      const startResponse = await startRoutePost(
        new Request("http://localhost:3000/api/singleplayer/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ difficulty: "easy" }),
        }),
      );
      expect(startResponse.status).toBe(401);
      expect(startResponse.headers.get("cache-control")).toBe("no-store");
      expect(await startResponse.json()).toEqual({ error: "UNAUTHORIZED" });

      const beginResponse = await beginRoutePost(
        new Request("http://localhost:3000/api/singleplayer/begin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: "foo" }),
        }),
      );
      expect(beginResponse.status).toBe(401);
      expect(beginResponse.headers.get("cache-control")).toBe("no-store");
      expect(await beginResponse.json()).toEqual({ error: "UNAUTHORIZED" });

      const finishResponse = await finishRoutePost(
        new Request("http://localhost:3000/api/singleplayer/finish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: "foo", beginToken: "bar" }),
        }),
      );
      expect(finishResponse.status).toBe(401);
      expect(finishResponse.headers.get("cache-control")).toBe("no-store");
      expect(await finishResponse.json()).toEqual({ error: "UNAUTHORIZED" });
    } finally {
      if (originalDbUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = originalDbUrl;
      }
    }
  });

  it("returns 503 SIGNING_NOT_CONFIGURED when signing secret is missing, and 400 on invalid start body", async () => {
    const badBody = await handleSinglePlayerStart(
      { difficulty: "nightmare" },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    expect(badBody.status).toBe(400);

    const noSecret = await handleSinglePlayerStart(
      { difficulty: "easy" },
      { session: alice, signingSecret: null, nowMs: BASE_NOW_MS },
    );
    expect(noSecret).toEqual({
      status: 503,
      body: { error: "SIGNING_NOT_CONFIGURED" },
    });
  });

  it("issues a valid HMAC-signed start token matching SinglePlayerStartResponseSchema", async () => {
    const startRes = await handleSinglePlayerStart(
      { difficulty: "medium" },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );

    expect(startRes.status).toBe(200);
    if (startRes.status !== 200) throw new Error("Expected 200");

    expect(() => SinglePlayerStartResponseSchema.parse(startRes.body)).not.toThrow();
    expect(startRes.body.difficulty).toBe("medium");
    expect(startRes.body.issuedAt).toBe(BASE_NOW_MS);

    const decoded = await verifySignedToken<unknown>(startRes.body.token, TEST_SECRET);
    const parsedToken = SinglePlayerTokenPayloadSchema.parse(decoded);
    expect(parsedToken).toEqual({
      sessionId: startRes.body.sessionId,
      userId: alice.id,
      difficulty: "medium",
      promptSeed: startRes.body.promptSeed,
      issuedAt: BASE_NOW_MS,
    });
  });

  it("begin rejects foreign user token", async () => {
    const startRes = await handleSinglePlayerStart(
      { difficulty: "easy" },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    if (startRes.status !== 200) throw new Error("Expected 200");

    const beginRes = await handleSinglePlayerBegin(
      { token: startRes.body.token },
      { session: bob, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS + 1_000 },
    );
    expect(beginRes).toEqual({
      status: 403,
      body: { error: "TOKEN_USER_MISMATCH" },
    });
  });

  it("start token 2h old still begins", async () => {
    expect(SINGLEPLAYER_TOKEN_TTL_MS).toBe(24 * 60 * 60 * 1000);
    expect(BEGIN_LATENCY_SLACK_MS).toBe(5_000);
    expect(FINISH_AFTER_BEGIN_TTL_MS).toBe(30 * 60 * 1000);

    const startRes = await handleSinglePlayerStart(
      { difficulty: "easy" },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    if (startRes.status !== 200) throw new Error("Expected 200");

    const twoHoursLater = BASE_NOW_MS + 2 * 60 * 60 * 1000;
    const beginRes = await handleSinglePlayerBegin(
      { token: startRes.body.token },
      { session: alice, signingSecret: TEST_SECRET, nowMs: twoHoursLater },
    );
    expect(beginRes.status).toBe(200);
    if (beginRes.status !== 200) throw new Error("Expected 200");

    expect(() =>
      SinglePlayerBeginResponseSchema.parse(beginRes.body),
    ).not.toThrow();
    const decoded = await verifySignedToken<unknown>(
      beginRes.body.beginToken,
      TEST_SECRET,
    );
    expect(SinglePlayerBeginTokenPayloadSchema.parse(decoded)).toEqual({
      sessionId: startRes.body.sessionId,
      userId: alice.id,
      beganAt: twoHoursLater,
    });

    const prompt = generatePrompt("easy", startRes.body.promptSeed);
    const finishRes = await handleSinglePlayerFinish(
      {
        token: startRes.body.token,
        beginToken: beginRes.body.beginToken,
        correctChars: prompt.text.length,
        totalTypedChars: prompt.text.length,
        correctKeystrokes: prompt.text.length,
        totalKeystrokes: prompt.text.length,
        clientDurationMs: 22_000,
      },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: twoHoursLater + 22_000,
      },
    );
    expect(finishRes.status).toBe(200);

    // Start token > 24h old is rejected
    const expiredBeginRes = await handleSinglePlayerBegin(
      { token: startRes.body.token },
      {
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 24 * 60 * 60 * 1000 + 1,
      },
    );
    expect(expiredBeginRes).toEqual({
      status: 400,
      body: { error: "TOKEN_EXPIRED" },
    });
  });

  it("finish rejects missing/foreign beginToken", async () => {
    const aliceStart = await handleSinglePlayerStart(
      { difficulty: "easy" },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    if (aliceStart.status !== 200) throw new Error("Expected 200");
    const aliceStart2 = await handleSinglePlayerStart(
      { difficulty: "easy" },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS + 10 },
    );
    if (aliceStart2.status !== 200) throw new Error("Expected 200");
    const aliceBegin2 = await handleSinglePlayerBegin(
      { token: aliceStart2.body.token },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS + 100 },
    );
    if (aliceBegin2.status !== 200) throw new Error("Expected 200");

    const bobStart = await handleSinglePlayerStart(
      { difficulty: "easy" },
      { session: bob, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    if (bobStart.status !== 200) throw new Error("Expected 200");
    const bobBegin = await handleSinglePlayerBegin(
      { token: bobStart.body.token },
      { session: bob, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS + 100 },
    );
    if (bobBegin.status !== 200) throw new Error("Expected 200");

    const prompt = generatePrompt("easy", aliceStart.body.promptSeed);
    const finishCounts = {
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
      clientDurationMs: 20_000,
    };

    // 1. Missing beginToken
    const missingBegin = await handleSinglePlayerFinish(
      {
        token: aliceStart.body.token,
        ...finishCounts,
      },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 20_100,
      },
    );
    expect(missingBegin).toEqual({
      status: 400,
      body: { error: "INVALID_REQUEST" },
    });

    // 2. Foreign user's beginToken
    const foreignBegin = await handleSinglePlayerFinish(
      {
        token: aliceStart.body.token,
        beginToken: bobBegin.body.beginToken,
        ...finishCounts,
      },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 20_100,
      },
    );
    expect(foreignBegin).toEqual({
      status: 403,
      body: { error: "TOKEN_USER_MISMATCH" },
    });

    // 3. Same user's beginToken from a different sessionId
    const wrongSessionBegin = await handleSinglePlayerFinish(
      {
        token: aliceStart.body.token,
        beginToken: aliceBegin2.body.beginToken,
        ...finishCounts,
      },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 20_100,
      },
    );
    expect(wrongSessionBegin.status).toBe(400);

    expect(await db.select().from(recentMatches)).toHaveLength(0);
    expect(await db.select().from(leaderboardEntries)).toHaveLength(0);
    expect(await db.select().from(userStats)).toHaveLength(0);
  });

  it("finish clamps forged short duration to elapsed-since-begin minus 5s", async () => {
    const startRes = await handleSinglePlayerStart(
      { difficulty: "easy" },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    if (startRes.status !== 200) throw new Error("Expected 200");

    const beganAt = BASE_NOW_MS + 10_000;
    const beginRes = await handleSinglePlayerBegin(
      { token: startRes.body.token },
      { session: alice, signingSecret: TEST_SECRET, nowMs: beganAt },
    );
    if (beginRes.status !== 200) throw new Error("Expected 200");

    const prompt = generatePrompt("easy", startRes.body.promptSeed);
    const finishAt = beganAt + 30_000; // 30s elapsed since begin
    const forgedClientDurationMs = 2_000; // forged short duration (>= 500ms)
    const expectedEffectiveDurationMs = 25_000; // 30_000 - 5_000

    const finishRes = await handleSinglePlayerFinish(
      {
        token: startRes.body.token,
        beginToken: beginRes.body.beginToken,
        correctChars: prompt.text.length,
        totalTypedChars: prompt.text.length,
        correctKeystrokes: prompt.text.length,
        totalKeystrokes: prompt.text.length,
        clientDurationMs: forgedClientDurationMs,
      },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: finishAt,
      },
    );

    expect(finishRes.status).toBe(200);
    if (finishRes.status !== 200) throw new Error("Expected 200");

    const expectedMetrics = calculateMetrics({
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
      elapsedMs: expectedEffectiveDurationMs,
    });

    expect(finishRes.body.wpmTenths).toBe(expectedMetrics.wpmTenths);
    expect(finishRes.body.grossWpmTenths).toBe(expectedMetrics.grossWpmTenths);
    expect(finishRes.body.flagged).toBe(false);

    const [stored] = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.id, startRes.body.sessionId));
    expect(stored?.durationMs).toBe(expectedEffectiveDurationMs);
    expect(stored?.wpmTenths).toBe(expectedMetrics.wpmTenths);
  });

  it("finish rejects duration longer than elapsed+5s", async () => {
    const startRes = await handleSinglePlayerStart(
      { difficulty: "easy" },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    if (startRes.status !== 200) throw new Error("Expected 200");

    const beganAt = BASE_NOW_MS + 5_000;
    const beginRes = await handleSinglePlayerBegin(
      { token: startRes.body.token },
      { session: alice, signingSecret: TEST_SECRET, nowMs: beganAt },
    );
    if (beginRes.status !== 200) throw new Error("Expected 200");

    const prompt = generatePrompt("easy", startRes.body.promptSeed);
    const finishAt = beganAt + 10_000;

    const tooLongRes = await handleSinglePlayerFinish(
      {
        token: startRes.body.token,
        beginToken: beginRes.body.beginToken,
        correctChars: prompt.text.length,
        totalTypedChars: prompt.text.length,
        correctKeystrokes: prompt.text.length,
        totalKeystrokes: prompt.text.length,
        clientDurationMs: 15_001,
      },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: finishAt,
      },
    );
    expect(tooLongRes).toEqual({
      status: 400,
      body: { error: "INVALID_DURATION" },
    });

    // Exact boundary elapsed + 5_000 succeeds
    const atBoundaryRes = await handleSinglePlayerFinish(
      {
        token: startRes.body.token,
        beginToken: beginRes.body.beginToken,
        correctChars: prompt.text.length,
        totalTypedChars: prompt.text.length,
        correctKeystrokes: prompt.text.length,
        totalKeystrokes: prompt.text.length,
        clientDurationMs: 15_000,
      },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: finishAt,
      },
    );
    expect(atBoundaryRes.status).toBe(200);
  });

  it("Review Focus #1: returns 403 TOKEN_USER_MISMATCH when another user submits Alice's token", async () => {
    const startRes = await handleSinglePlayerStart(
      { difficulty: "easy" },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    if (startRes.status !== 200) throw new Error("Expected 200");
    const beginRes = await handleSinglePlayerBegin(
      { token: startRes.body.token },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS + 100 },
    );
    if (beginRes.status !== 200) throw new Error("Expected 200");

    const prompt = generatePrompt("easy", startRes.body.promptSeed);

    const finishRes = await handleSinglePlayerFinish(
      {
        token: startRes.body.token,
        beginToken: beginRes.body.beginToken,
        correctChars: prompt.text.length,
        totalTypedChars: prompt.text.length,
        correctKeystrokes: prompt.text.length,
        totalKeystrokes: prompt.text.length,
        clientDurationMs: 20_000,
      },
      {
        db,
        session: bob,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 20_100,
      },
    );

    expect(finishRes).toEqual({
      status: 403,
      body: { error: "TOKEN_USER_MISMATCH" },
    });

    const matches = await db.select().from(recentMatches);
    const entries = await db.select().from(leaderboardEntries);
    const stats = await db.select().from(userStats);
    expect(matches).toHaveLength(0);
    expect(entries).toHaveLength(0);
    expect(stats).toHaveLength(0);
  });

  it("Review Focus #1: returns 409 ALREADY_SETTLED on replay and never increments games_played twice", async () => {
    const startRes = await handleSinglePlayerStart(
      { difficulty: "easy" },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    if (startRes.status !== 200) throw new Error("Expected 200");
    const beginRes = await handleSinglePlayerBegin(
      { token: startRes.body.token },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS + 100 },
    );
    if (beginRes.status !== 200) throw new Error("Expected 200");

    const prompt = generatePrompt("easy", startRes.body.promptSeed);
    const finishBody = {
      token: startRes.body.token,
      beginToken: beginRes.body.beginToken,
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
      clientDurationMs: 20_000,
    };

    const first = await handleSinglePlayerFinish(finishBody, {
      db,
      session: alice,
      signingSecret: TEST_SECRET,
      nowMs: BASE_NOW_MS + 20_200,
    });
    expect(first.status).toBe(200);

    const replay = await handleSinglePlayerFinish(finishBody, {
      db,
      session: alice,
      signingSecret: TEST_SECRET,
      nowMs: BASE_NOW_MS + 25_000,
    });
    expect(replay).toEqual({
      status: 409,
      body: { error: "ALREADY_SETTLED" },
    });

    const [stats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, alice.id));
    expect(stats?.gamesPlayed).toBe(1);
    expect(stats?.totalWordsTyped).toBe(prompt.words.length);

    const matches = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.userId, alice.id));
    expect(matches).toHaveLength(1);
  });

  it("Review Focus #2: rejects tampered HMAC, expired begin token (>30 min), forged durations, and correctChars > prompt.text.length with 400", async () => {
    const startRes = await handleSinglePlayerStart(
      { difficulty: "easy" },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    if (startRes.status !== 200) throw new Error("Expected 200");
    const beginRes = await handleSinglePlayerBegin(
      { token: startRes.body.token },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    if (beginRes.status !== 200) throw new Error("Expected 200");

    const prompt = generatePrompt("easy", startRes.body.promptSeed);
    const basePayload = {
      token: startRes.body.token,
      beginToken: beginRes.body.beginToken,
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
      clientDurationMs: 20_000,
    };

    // 1. Tampered HMAC signature
    const lastChar = startRes.body.token.slice(-1);
    const flippedLast = lastChar === "a" ? "b" : "a";
    const tamperedToken = startRes.body.token.slice(0, -1) + flippedLast;
    const tamperedRes = await handleSinglePlayerFinish(
      { ...basePayload, token: tamperedToken },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 20_200,
      },
    );
    expect(tamperedRes).toEqual({
      status: 400,
      body: { error: "INVALID_TOKEN" },
    });

    // 2. Malformed token payload signed with valid secret (schema failure)
    const malformedSignedToken = await createSignedToken(
      { sessionId: "not-a-uuid", userId: alice.id },
      TEST_SECRET,
    );
    const malformedRes = await handleSinglePlayerFinish(
      { ...basePayload, token: malformedSignedToken },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 20_200,
      },
    );
    expect(malformedRes).toEqual({
      status: 400,
      body: { error: "INVALID_TOKEN" },
    });

    // 3. Expired begin token (> 30 minutes after begin)
    const expiredRes = await handleSinglePlayerFinish(basePayload, {
      db,
      session: alice,
      signingSecret: TEST_SECRET,
      nowMs: BASE_NOW_MS + 30 * 60 * 1000 + 1,
    });
    expect(expiredRes).toEqual({
      status: 400,
      body: { error: "TOKEN_EXPIRED" },
    });

    // 4. Forged duration < 500ms
    const tooShortRes = await handleSinglePlayerFinish(
      { ...basePayload, clientDurationMs: 499 },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 20_000,
      },
    );
    expect(tooShortRes).toEqual({
      status: 400,
      body: { error: "INVALID_DURATION" },
    });

    // 5. Forged duration > (now - beganAt) + 5000
    const tooLongRes = await handleSinglePlayerFinish(
      { ...basePayload, clientDurationMs: 15_001 },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 10_000,
      },
    );
    expect(tooLongRes).toEqual({
      status: 400,
      body: { error: "INVALID_DURATION" },
    });

    // 6. Forged correctChars > prompt.text.length
    const tooManyCharsRes = await handleSinglePlayerFinish(
      {
        ...basePayload,
        correctChars: prompt.text.length + 1,
        totalTypedChars: prompt.text.length + 1,
      },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 20_200,
      },
    );
    expect(tooManyCharsRes.status).toBe(400);

    // 7. Invalid body shape
    const invalidBodyRes = await handleSinglePlayerFinish(
      { token: "" },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 20_200,
      },
    );
    expect(invalidBodyRes.status).toBe(400);

    // Ensure none of the rejected requests polluted the database
    expect(await db.select().from(recentMatches)).toHaveLength(0);
    expect(await db.select().from(leaderboardEntries)).toHaveLength(0);
    expect(await db.select().from(userStats)).toHaveLength(0);
  });

  it("settles ranked run (accuracyBps >= 8500, wpmTenths <= 2600), inserts leaderboard_entries, and tracks PB updates", async () => {
    const startRes = await handleSinglePlayerStart(
      { difficulty: "easy" },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    if (startRes.status !== 200) throw new Error("Expected 200");
    const beginRes = await handleSinglePlayerBegin(
      { token: startRes.body.token },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS + 100 },
    );
    if (beginRes.status !== 200) throw new Error("Expected 200");

    const prompt = generatePrompt("easy", startRes.body.promptSeed);

    const finishRes = await handleSinglePlayerFinish(
      {
        token: startRes.body.token,
        beginToken: beginRes.body.beginToken,
        correctChars: prompt.text.length,
        totalTypedChars: prompt.text.length,
        correctKeystrokes: 192,
        totalKeystrokes: 200,
        clientDurationMs: 25_000,
        telemetrySummary: {
          meanIkiMs: 130,
          stdDevIkiMs: 22,
          pasteBlockedCount: 0,
        },
      },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 25_200,
      },
    );

    expect(finishRes.status).toBe(200);
    if (finishRes.status !== 200) throw new Error("Expected 200");

    expect(() => SinglePlayerFinishResponseSchema.parse(finishRes.body)).not.toThrow();
    expect(finishRes.body).toMatchObject({
      settled: true,
      alreadySettled: false,
      matchId: startRes.body.sessionId,
      isNewPersonalBest: true,
      isRanked: true,
      flagged: false,
      flagReason: null,
      accuracyBps: 9600,
    });
    expect(finishRes.body.wpmTenths).toBeGreaterThan(0);
    expect(finishRes.body.wpmTenths).toBeLessThanOrEqual(2600);

    const entries = await db
      .select()
      .from(leaderboardEntries)
      .where(eq(leaderboardEntries.userId, alice.id));
    expect(entries).toHaveLength(1);
    expect(entries[0]?.bestWpmTenths).toBe(finishRes.body.wpmTenths);
    expect(entries[0]?.accuracyBps).toBe(9600);
    expect(entries[0]?.matchId).toBe(startRes.body.sessionId);

    const matches = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.userId, alice.id));
    expect(matches).toHaveLength(1);
    expect(matches[0]?.isRanked).toBe(true);
    expect(matches[0]?.flagged).toBe(false);
    expect(matches[0]?.telemetrySummary).toEqual({
      meanIkiMs: 130,
      stdDevIkiMs: 22,
      pasteBlockedCount: 0,
    });

    // Slower second run -> saved, isNewPersonalBest: false
    const startRes2 = await handleSinglePlayerStart(
      { difficulty: "easy" },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS + 60_000 },
    );
    if (startRes2.status !== 200) throw new Error("Expected 200");
    const beginRes2 = await handleSinglePlayerBegin(
      { token: startRes2.body.token },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS + 60_100 },
    );
    if (beginRes2.status !== 200) throw new Error("Expected 200");
    const prompt2 = generatePrompt("easy", startRes2.body.promptSeed);

    const finishRes2 = await handleSinglePlayerFinish(
      {
        token: startRes2.body.token,
        beginToken: beginRes2.body.beginToken,
        correctChars: prompt2.text.length,
        totalTypedChars: prompt2.text.length,
        correctKeystrokes: 196,
        totalKeystrokes: 200,
        clientDurationMs: 45_000,
      },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 105_200,
      },
    );
    expect(finishRes2.status).toBe(200);
    if (finishRes2.status !== 200) throw new Error("Expected 200");
    expect(finishRes2.body.isRanked).toBe(true);
    expect(finishRes2.body.isNewPersonalBest).toBe(false);

    const [stats] = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, alice.id));
    expect(stats?.gamesPlayed).toBe(2);
  });

  it("saves low-accuracy run (accuracyBps < 8500) to recent_matches as unranked and skips leaderboard_entries", async () => {
    const startRes = await handleSinglePlayerStart(
      { difficulty: "medium" },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    if (startRes.status !== 200) throw new Error("Expected 200");
    const beginRes = await handleSinglePlayerBegin(
      { token: startRes.body.token },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS + 100 },
    );
    if (beginRes.status !== 200) throw new Error("Expected 200");

    const prompt = generatePrompt("medium", startRes.body.promptSeed);

    const finishRes = await handleSinglePlayerFinish(
      {
        token: startRes.body.token,
        beginToken: beginRes.body.beginToken,
        correctChars: Math.floor(prompt.text.length * 0.8),
        totalTypedChars: prompt.text.length,
        correctKeystrokes: 240,
        totalKeystrokes: 300,
        clientDurationMs: 30_000,
      },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 30_500,
      },
    );

    expect(finishRes.status).toBe(200);
    if (finishRes.status !== 200) throw new Error("Expected 200");

    expect(() => SinglePlayerFinishResponseSchema.parse(finishRes.body)).not.toThrow();
    expect(finishRes.body).toMatchObject({
      settled: true,
      alreadySettled: false,
      isRanked: false,
      isNewPersonalBest: false,
      flagged: false,
      flagReason: null,
      accuracyBps: 8000,
    });

    const matches = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.userId, alice.id));
    expect(matches).toHaveLength(1);
    expect(matches[0]?.isRanked).toBe(false);
    expect(matches[0]?.flagged).toBe(false);

    const entries = await db
      .select()
      .from(leaderboardEntries)
      .where(eq(leaderboardEntries.userId, alice.id));
    expect(entries).toHaveLength(0);
  });

  it("flags implausible speed (wpmTenths > 2600), saves to recent_matches with IMPLAUSIBLE_WPM, and skips leaderboard_entries", async () => {
    const startRes = await handleSinglePlayerStart(
      { difficulty: "easy" },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    if (startRes.status !== 200) throw new Error("Expected 200");
    const beginRes = await handleSinglePlayerBegin(
      { token: startRes.body.token },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS + 100 },
    );
    if (beginRes.status !== 200) throw new Error("Expected 200");

    const prompt = generatePrompt("easy", startRes.body.promptSeed);
    // Typing full ~150+ chars in 1000ms -> > 1,800 WPM (>> 260 WPM / 2600 tenths)
    const finishRes = await handleSinglePlayerFinish(
      {
        token: startRes.body.token,
        beginToken: beginRes.body.beginToken,
        correctChars: prompt.text.length,
        totalTypedChars: prompt.text.length,
        correctKeystrokes: prompt.text.length,
        totalKeystrokes: prompt.text.length,
        clientDurationMs: 1_000,
      },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 1_100,
      },
    );

    expect(finishRes.status).toBe(200);
    if (finishRes.status !== 200) throw new Error("Expected 200");

    expect(() => SinglePlayerFinishResponseSchema.parse(finishRes.body)).not.toThrow();
    expect(finishRes.body).toMatchObject({
      settled: true,
      alreadySettled: false,
      isRanked: false,
      isNewPersonalBest: false,
      flagged: true,
      flagReason: "IMPLAUSIBLE_WPM",
    });
    expect(finishRes.body.wpmTenths).toBeGreaterThan(2600);

    const matches = await db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.userId, alice.id));
    expect(matches).toHaveLength(1);
    expect(matches[0]?.isRanked).toBe(false);
    expect(matches[0]?.flagged).toBe(true);
    expect(matches[0]?.flagReason).toBe("IMPLAUSIBLE_WPM");

    const entries = await db
      .select()
      .from(leaderboardEntries)
      .where(eq(leaderboardEntries.userId, alice.id));
    expect(entries).toHaveLength(0);
  });

  it("rejects partial sprints, all-zero payloads, and int32-overflowing character counts", async () => {
    const startHard = await handleSinglePlayerStart(
      { difficulty: "hard" },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS },
    );
    if (startHard.status !== 200) throw new Error("Expected 200");
    const beginHard = await handleSinglePlayerBegin(
      { token: startHard.body.token },
      { session: alice, signingSecret: TEST_SECRET, nowMs: BASE_NOW_MS + 50 },
    );
    if (beginHard.status !== 200) throw new Error("Expected 200");

    const hardPrompt = generatePrompt("hard", startHard.body.promptSeed);

    // (a) 10-char partial submission on a Hard prompt -> 400 INCOMPLETE_SPRINT
    const partialRes = await handleSinglePlayerFinish(
      {
        token: startHard.body.token,
        beginToken: beginHard.body.beginToken,
        correctChars: 10,
        totalTypedChars: 10,
        correctKeystrokes: 10,
        totalKeystrokes: 10,
        clientDurationMs: 500,
      },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 600,
      },
    );
    expect(partialRes).toEqual({
      status: 400,
      body: { error: "INCOMPLETE_SPRINT" },
    });

    // (b) All-zero submission -> 400 INCOMPLETE_SPRINT
    const zeroRes = await handleSinglePlayerFinish(
      {
        token: startHard.body.token,
        beginToken: beginHard.body.beginToken,
        correctChars: 0,
        totalTypedChars: 0,
        correctKeystrokes: 0,
        totalKeystrokes: 0,
        clientDurationMs: 500,
      },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 600,
      },
    );
    expect(zeroRes).toEqual({
      status: 400,
      body: { error: "INCOMPLETE_SPRINT" },
    });

    // (c) Huge totalTypedChars: 100_000_000 -> 400 INVALID_REQUEST (capped before scoring/Postgres)
    const hugeRes = await handleSinglePlayerFinish(
      {
        token: startHard.body.token,
        beginToken: beginHard.body.beginToken,
        correctChars: hardPrompt.text.length,
        totalTypedChars: 100_000_000,
        correctKeystrokes: hardPrompt.text.length,
        totalKeystrokes: 100_000_000,
        clientDurationMs: 500,
      },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 600,
      },
    );
    expect(hugeRes).toEqual({
      status: 400,
      body: { error: "INVALID_REQUEST" },
    });

    // (d) Over-inflated totalTypedChars > prompt.text.length * 10 (within 50_000 cap) -> 400 INVALID_CHAR_COUNT
    const inflatedRes = await handleSinglePlayerFinish(
      {
        token: startHard.body.token,
        beginToken: beginHard.body.beginToken,
        correctChars: hardPrompt.text.length,
        totalTypedChars: hardPrompt.text.length * 10 + 1,
        correctKeystrokes: hardPrompt.text.length,
        totalKeystrokes: hardPrompt.text.length * 10 + 1,
        clientDurationMs: 20_000,
      },
      {
        db,
        session: alice,
        signingSecret: TEST_SECRET,
        nowMs: BASE_NOW_MS + 20_100,
      },
    );
    expect(inflatedRes).toEqual({
      status: 400,
      body: { error: "INVALID_CHAR_COUNT" },
    });

    // Confirm none of the rejected payloads wrote to the database
    expect(await db.select().from(recentMatches)).toHaveLength(0);
    expect(await db.select().from(leaderboardEntries)).toHaveLength(0);
    expect(await db.select().from(userStats)).toHaveLength(0);
  });
});
