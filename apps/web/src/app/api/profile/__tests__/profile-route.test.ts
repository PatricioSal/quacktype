// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { ProfileResponseSchema, type Plan, type UserRole } from "@typing-game/shared";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppDatabase } from "@/db";
import { schema, users } from "@/db/schema";
import {
  MAX_RECENT_MATCHES_PER_USER,
  settleMatchResult,
} from "@/db/settlement";
import { handleGetProfile } from "@/lib/profile-service";
import type { AuthenticatedUser } from "@/lib/session";
import { GET as profileRouteGet } from "../route";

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
  user: {
    id: string;
    name: string;
    displayName: string | null;
    email: string;
    plan: Plan;
    role?: UserRole;
  },
): Promise<AuthenticatedUser> {
  const role: UserRole = user.role ?? "user";
  await db.insert(users).values({
    id: user.id,
    name: user.name,
    email: user.email,
    displayName: user.displayName,
    image: null,
    plan: user.plan,
    role,
  });

  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName ?? user.name,
    image: null,
    plan: user.plan,
    role,
  };
}

describe("User Profile API (/api/profile, PGlite real Postgres)", () => {
  let client: PGlite;
  let db: AppDatabase;
  let alice: AuthenticatedUser;

  beforeEach(async () => {
    const setup = await createTestDb();
    client = setup.client;
    db = setup.db;
    alice = await seedUser(db, {
      id: "user-alice",
      name: "Alice Lovelace",
      displayName: "Alice",
      email: "alice@example.com",
      plan: "pro",
    });
  });

  afterEach(async () => {
    await client.close();
  });

  it("returns 401 UNAUTHORIZED when unauthenticated (service & route handler)", async () => {
    const serviceRes = await handleGetProfile({ db, session: null });
    expect(serviceRes).toEqual({
      status: 401,
      body: { error: "UNAUTHORIZED" },
    });

    const originalDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      const routeRes = await profileRouteGet(
        new Request("http://localhost:3000/api/profile", { method: "GET" }),
      );
      expect(routeRes.status).toBe(401);
      expect(routeRes.headers.get("cache-control")).toBe("no-store");
      expect(await routeRes.json()).toEqual({ error: "UNAUTHORIZED" });
    } finally {
      if (originalDbUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = originalDbUrl;
      }
    }
  });

  it("returns 503 DATABASE_NOT_CONFIGURED when db is null for an authenticated session", async () => {
    const res = await handleGetProfile({ db: null, session: alice });
    expect(res).toEqual({
      status: 503,
      body: { error: "DATABASE_NOT_CONFIGURED" },
    });
  });

  it("returns 404 USER_NOT_FOUND when the authenticated user row does not exist", async () => {
    const res = await handleGetProfile({
      db,
      session: { id: "missing-user-id" },
    });
    expect(res).toEqual({
      status: 404,
      body: { error: "USER_NOT_FOUND" },
    });
  });

  it("returns 200 with full ProfileResponse (stats, personalBests, rolling 25-match history) validated against ProfileResponseSchema", async () => {
    // Seed 27 matches: newest 25 should remain, oldest 2 pruned
    for (let i = 1; i <= 27; i++) {
      const isMultiplayer = i === 27;
      const isFlagged = i === 26;
      const isUnranked = i === 25;
      await settleMatchResult(db, {
        matchId: `match-${String(i).padStart(2, "0")}`,
        userId: alice.id,
        mode: isMultiplayer ? "multiplayer" : "single",
        roomType: isMultiplayer ? "public" : "solo",
        difficulty: isMultiplayer ? "hard" : i % 2 === 0 ? "medium" : "easy",
        isRanked: !isUnranked,
        flagged: isFlagged,
        flagReason: isFlagged ? "implausible_iki" : null,
        wpmTenths: 800 + i * 10,
        grossWpmTenths: 820 + i * 10,
        accuracyBps: isUnranked ? 8100 : 9750,
        durationMs: 20_000 + i * 100,
        wordsTyped: 30,
        placement: isMultiplayer ? 1 : null,
        playerCount: isMultiplayer ? 4 : 1,
        achievedAt: new Date(Date.UTC(2026, 11, 5, 10, i, 0)),
      });
    }

    const res = await handleGetProfile({ db, session: alice });
    expect(res.status).toBe(200);
    if (res.status !== 200) throw new Error("Expected 200");

    expect(() => ProfileResponseSchema.parse(res.body)).not.toThrow();

    expect(res.body.user).toEqual({
      id: "user-alice",
      email: "alice@example.com",
      displayName: "Alice",
      image: null,
      plan: "pro",
      role: "user",
      badge: "supporter",
      profilePublic: true,
    });

    expect(res.body.stats.gamesPlayed).toBe(27);
    expect(res.body.stats.multiplayerWins).toBe(1);
    // Match 26 is flagged, so its 30 words are excluded from totalWordsTyped (P4)
    expect(res.body.stats.totalWordsTyped).toBe(26 * 30);
    expect(res.body.stats.avgWpmTenths).toBeGreaterThan(0);

    // Personal bests: easy single (match-23 -> 1030), medium single (match-24 -> 1040), hard multiplayer (match-27 -> 1070)
    expect(res.body.personalBests).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          difficulty: "easy",
          mode: "single",
          bestWpmTenths: 1030,
          accuracyBps: 9750,
        }),
        expect.objectContaining({
          difficulty: "medium",
          mode: "single",
          bestWpmTenths: 1040,
          accuracyBps: 9750,
        }),
        expect.objectContaining({
          difficulty: "hard",
          mode: "multiplayer",
          bestWpmTenths: 1070,
          accuracyBps: 9750,
        }),
      ]),
    );

    // Rolling history capped at 25 newest matches, newest first
    expect(res.body.recentMatches).toHaveLength(MAX_RECENT_MATCHES_PER_USER);
    expect(res.body.recentMatches[0]?.id).toBe("match-27");
    expect(res.body.recentMatches[0]?.isRanked).toBe(true);
    expect(res.body.recentMatches[0]?.flagged).toBe(false);

    expect(res.body.recentMatches[1]?.id).toBe("match-26");
    expect(res.body.recentMatches[1]?.flagged).toBe(true);
    expect(res.body.recentMatches[1]?.isRanked).toBe(false);

    expect(res.body.recentMatches[2]?.id).toBe("match-25");
    expect(res.body.recentMatches[2]?.flagged).toBe(false);
    expect(res.body.recentMatches[2]?.isRanked).toBe(false);

    expect(res.body.recentMatches[24]?.id).toBe("match-03");
  });

  it("returns role: 'admin' with plan: 'free' for an admin account", async () => {
    const owner = await seedUser(db, {
      id: "user-owner",
      name: "Patricio",
      displayName: "Patricio",
      email: "owner@example.com",
      plan: "free",
      role: "admin",
    });

    const res = await handleGetProfile({ db, session: owner });
    expect(res.status).toBe(200);
    if (res.status !== 200) throw new Error("Expected 200");

    expect(() => ProfileResponseSchema.parse(res.body)).not.toThrow();
    expect(res.body.user.plan).toBe("free");
    expect(res.body.user.role).toBe("admin");
  });
});
