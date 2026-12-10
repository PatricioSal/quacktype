// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import {
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_VISUAL_SETTINGS,
  PlayerSearchResponseSchema,
  PublicPlayerProfileResponseSchema,
  type DuckCosmetics,
} from "@typing-game/shared";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppDatabase } from "../index";
import { schema, userPreferences, users } from "../schema";
import {
  getPublicPlayerProfile,
  searchPublicPlayers,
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

describe("Public player profiles & search DB privacy (PGlite)", () => {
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

  it("getPublicPlayerProfile enforces strict zero-leakage allowlist and excludes private/flagged matches", async () => {
    const customDuck: DuckCosmetics = {
      finish: "classic-gold",
      accessory: "crown",
      trail: "sparks",
    };

    await db.insert(users).values({
      id: "user_secret_1",
      name: "Secret Real Name",
      email: "secret.real.person@example.com",
      emailVerified: true,
      image: "https://avatars.githubusercontent.com/u/12345",
      displayName: "FastDuck",
      plan: "pro",
      role: "admin",
      profilePublic: true,
      createdAt: new Date("2026-12-09T18:30:00.000Z"),
    });

    await db.insert(userPreferences).values({
      userId: "user_secret_1",
      visualSettings: {
        ...DEFAULT_VISUAL_SETTINGS,
        theme: "obsidian",
        duck: customDuck,
      },
      activeLayout: {
        ...DEFAULT_LAYOUT_CONFIG,
        presetId: "custom",
        typingBoxWidth: "wide",
      },
    });

    // 1. Clean solo match
    await settleMatchResult(db, {
      matchId: "solo_secret_match_id",
      userId: "user_secret_1",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 1120,
      grossWpmTenths: 1140,
      accuracyBps: 9850,
      durationMs: 18_000,
      wordsTyped: 30,
      achievedAt: new Date("2026-12-09T10:00:00.000Z"),
    });

    // 2. Clean public multiplayer match
    await settleMatchResult(db, {
      matchId: "public_secret_match_id",
      userId: "user_secret_1",
      mode: "multiplayer",
      roomType: "public",
      difficulty: "medium",
      isRanked: true,
      wpmTenths: 1040,
      grossWpmTenths: 1060,
      accuracyBps: 9700,
      durationMs: 24_000,
      wordsTyped: 45,
      placement: 1,
      playerCount: 3,
      achievedAt: new Date("2026-12-09T11:00:00.000Z"),
    });

    // 3. Private room match (must NOT appear in public recentMatches)
    await settleMatchResult(db, {
      matchId: "private_room_secret_id",
      userId: "user_secret_1",
      mode: "multiplayer",
      roomType: "private",
      difficulty: "hard",
      isRanked: true,
      wpmTenths: 990,
      grossWpmTenths: 1000,
      accuracyBps: 9600,
      durationMs: 32_000,
      wordsTyped: 50,
      placement: 2,
      playerCount: 2,
      achievedAt: new Date("2026-12-09T12:00:00.000Z"),
    });

    // 4. Flagged match (must NOT appear in public recentMatches OR stats.gamesPlayed)
    await settleMatchResult(db, {
      matchId: "flagged_secret_match_id",
      userId: "user_secret_1",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: false,
      wpmTenths: 2990,
      grossWpmTenths: 3000,
      accuracyBps: 9900,
      durationMs: 4_000,
      wordsTyped: 30,
      flagged: true,
      flagReason: "IMPLAUSIBLE_WPM",
      telemetrySummary: {
        meanIkiMs: 45,
        stdDevIkiMs: 12,
        pasteBlockedCount: 2,
      },
      achievedAt: new Date("2026-12-09T13:00:00.000Z"),
    });

    const result = await getPublicPlayerProfile(db, "user_secret_1");
    expect(result).not.toBeNull();
    if (!result) throw new Error("Expected public profile");

    expect(() => PublicPlayerProfileResponseSchema.parse(result)).not.toThrow();

    expect(Object.keys(result.player).sort()).toEqual([
      "displayName",
      "duck",
      "id",
      "memberSince",
    ]);
    expect(result.player).toEqual({
      id: "user_secret_1",
      displayName: "FastDuck",
      duck: customDuck,
      memberSince: "2026-12",
    });

    // Uses cleanGamesPlayed (3 non-flagged games), hiding the flagged run count
    expect(result.stats.gamesPlayed).toBe(3);
    expect(result.stats.multiplayerWins).toBe(1);

    // Only solo & public unflagged matches are exposed
    expect(result.recentMatches).toHaveLength(2);
    expect(result.recentMatches.map((m) => m.mode)).toEqual([
      "multiplayer",
      "single",
    ]);

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("secret.real.person@example.com");
    expect(serialized).not.toContain("Secret Real Name");
    expect(serialized).not.toContain("avatars.githubusercontent.com");
    expect(serialized).not.toContain('"pro"');
    expect(serialized).not.toContain('"admin"');
    expect(serialized).not.toContain('"private"');
    expect(serialized).not.toContain("IMPLAUSIBLE_WPM");
    expect(serialized).not.toContain("solo_secret_match_id");
    expect(serialized).not.toContain("public_secret_match_id");
    expect(serialized).not.toContain("private_room_secret_id");
    expect(serialized).not.toContain("flagged_secret_match_id");
    expect(serialized).not.toContain("telemetrySummary");
    expect(serialized).not.toContain("obsidian");
    expect(serialized).not.toContain("activeLayout");
    expect(serialized).not.toContain("typingBoxWidth");
  });

  it("hides private profiles from both getPublicPlayerProfile and searchPublicPlayers", async () => {
    await db.insert(users).values([
      {
        id: "u_public",
        name: "PublicUser",
        email: "pub@example.com",
        displayName: "OpenQuack",
        profilePublic: true,
      },
      {
        id: "u_private",
        name: "PrivateUser",
        email: "priv@example.com",
        displayName: "HiddenQuack",
        profilePublic: false,
      },
    ]);

    expect(await getPublicPlayerProfile(db, "u_private")).toBeNull();
    expect(await getPublicPlayerProfile(db, "u_missing")).toBeNull();

    const searchRes = await searchPublicPlayers(db, {
      query: "Quack",
      limit: 10,
    });
    expect(() => PlayerSearchResponseSchema.parse(searchRes)).not.toThrow();
    expect(searchRes.players.map((p) => p.id)).toEqual(["u_public"]);
  });

  it("searchPublicPlayers never leaks email or hidden OAuth name, escapes LIKE wildcards, orders by best WPM, and enforces limit", async () => {
    await db.insert(users).values([
      {
        id: "u_alpha",
        name: "SecretRealAlpha",
        email: "uniqueemailtoken@example.com",
        displayName: "FastDuck",
        profilePublic: true,
      },
      {
        id: "u_underscore",
        name: "Fast_Duck",
        email: "under@example.com",
        displayName: "Fast_Duck",
        profilePublic: true,
      },
      {
        id: "u_beta",
        name: "FastHare",
        email: "hare@example.com",
        displayName: "FastHare",
        profilePublic: true,
      },
    ]);

    await settleMatchResult(db, {
      matchId: "m_alpha",
      userId: "u_alpha",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 950,
      grossWpmTenths: 960,
      accuracyBps: 9800,
      durationMs: 20_000,
      wordsTyped: 30,
    });

    await settleMatchResult(db, {
      matchId: "m_beta",
      userId: "u_beta",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 1210,
      grossWpmTenths: 1220,
      accuracyBps: 9900,
      durationMs: 16_000,
      wordsTyped: 30,
    });

    // Searching by email or hidden raw OAuth name returns zero results
    expect(
      (await searchPublicPlayers(db, { query: "uniqueemailtoken", limit: 10 }))
        .players,
    ).toEqual([]);
    expect(
      (await searchPublicPlayers(db, { query: "SecretRealAlpha", limit: 10 }))
        .players,
    ).toEqual([]);

    // Literal underscore does NOT act as SQL single-char wildcard
    const underscoreWildcardTest = await searchPublicPlayers(db, {
      query: "Fast_Duck",
      limit: 10,
    });
    expect(underscoreWildcardTest.players.map((p) => p.id)).toEqual([
      "u_underscore",
    ]);

    const doubleUnderscoreTest = await searchPublicPlayers(db, {
      query: "__",
      limit: 10,
    });
    expect(doubleUnderscoreTest.players).toEqual([]);

    // Ordering: bestWpm DESC NULLS LAST (u_beta 121.0, u_alpha 95.0, u_underscore null) + limit enforcement
    const ordered = await searchPublicPlayers(db, { query: "Fast", limit: 2 });
    expect(ordered.players.map((p) => p.id)).toEqual(["u_beta", "u_alpha"]);
  });
});
