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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppDatabase } from "@/db";
import {
  accounts,
  leaderboardEntries,
  recentMatches,
  schema,
  sessions,
  userPreferences,
  userStats,
  users,
} from "@/db/schema";
import { settleMatchResult } from "@/db/settlement";
import type { AuthenticatedUser } from "@/lib/session";
import { DELETE as accountRouteDelete } from "../route";

let activeRouteDb: AppDatabase | null = null;
const getServerSessionMock = vi.fn<
  (reqHeaders?: Headers) => Promise<AuthenticatedUser | null>
>(async () => null);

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

vi.mock("@/lib/session", () => ({
  getServerSession: (reqHeaders?: Headers) => getServerSessionMock(reqHeaders),
}));

const DRIZZLE_DIR = path.resolve(
  import.meta.dirname,
  "../../../../../drizzle",
);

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

async function seedFullUser(
  db: AppDatabase,
  id: string,
  label: string,
): Promise<AuthenticatedUser> {
  const email = `${id}@example.com`;
  await db.insert(users).values({
    id,
    name: label,
    email,
    displayName: label,
    image: null,
    plan: "free",
    role: "user",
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

  return {
    id,
    email,
    displayName: label,
    image: null,
    plan: "free",
    role: "user",
  };
}

describe("DELETE /api/account route handler", () => {
  let client: PGlite;
  let db: AppDatabase;
  let alice: AuthenticatedUser;

  beforeEach(async () => {
    client = new PGlite();
    await applyGeneratedMigrations(client);
    db = drizzle(client, { schema }) as unknown as AppDatabase;
    activeRouteDb = db;
    getServerSessionMock.mockReset();
    getServerSessionMock.mockResolvedValue(null);
    alice = await seedFullUser(db, "user-alice", "Alice");
    await seedFullUser(db, "user-bob", "Bob");
  });

  afterEach(async () => {
    activeRouteDb = null;
    await client.close();
  });

  it("cross-origin DELETE /api/account returns 403", async () => {
    getServerSessionMock.mockResolvedValueOnce(alice);

    const res = await accountRouteDelete(
      new Request("http://localhost:3000/api/account", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
        },
        body: JSON.stringify({ confirmation: "DELETE" }),
      }),
    );

    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toEqual({ error: "FORBIDDEN_ORIGIN" });

    // User row must remain intact
    expect(
      await db.select().from(users).where(eq(users.id, alice.id)),
    ).toHaveLength(1);
  });

  it("returns 401 UNAUTHORIZED when unauthenticated", async () => {
    getServerSessionMock.mockResolvedValueOnce(null);

    const res = await accountRouteDelete(
      new Request("http://localhost:3000/api/account", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({ confirmation: "DELETE" }),
      }),
    );

    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    await expect(res.json()).resolves.toEqual({ error: "UNAUTHORIZED" });
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it("returns 200, cascade-deletes all user tables, and expires Better Auth session cookies", async () => {
    getServerSessionMock.mockResolvedValueOnce(alice);

    const res = await accountRouteDelete(
      new Request("http://localhost:3000/api/account", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({ confirmation: "DELETE" }),
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    await expect(res.json()).resolves.toEqual({ deleted: true });

    const setCookies = res.headers.getSetCookie();
    const expectedCookieNames = [
      "better-auth.session_token",
      "better-auth.session_data",
      "__Secure-better-auth.session_token",
      "__Secure-better-auth.session_data",
    ];
    expect(setCookies).toHaveLength(4);

    for (const cookieName of expectedCookieNames) {
      const header = setCookies.find((c) => c.startsWith(`${cookieName}=;`));
      expect(header, `Expected Set-Cookie for ${cookieName}`).toBeDefined();
      expect(header).toMatch(/Max-Age=0/i);
      expect(header).toMatch(/Path=\//i);
      expect(header).toMatch(/HttpOnly/i);
      expect(header).toMatch(/SameSite=Lax/i);
      if (cookieName.startsWith("__Secure-")) {
        expect(header).toMatch(/;\s*Secure\b/i);
      }
    }

    // Cascade deletion verified across all tables for Alice while Bob remains intact
    expect(
      await db.select().from(users).where(eq(users.id, alice.id)),
    ).toHaveLength(0);
    expect(
      await db.select().from(sessions).where(eq(sessions.userId, alice.id)),
    ).toHaveLength(0);
    expect(
      await db.select().from(accounts).where(eq(accounts.userId, alice.id)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(userPreferences)
        .where(eq(userPreferences.userId, alice.id)),
    ).toHaveLength(0);
    expect(
      await db.select().from(userStats).where(eq(userStats.userId, alice.id)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(leaderboardEntries)
        .where(eq(leaderboardEntries.userId, alice.id)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(recentMatches)
        .where(eq(recentMatches.userId, alice.id)),
    ).toHaveLength(0);

    expect(
      await db.select().from(users).where(eq(users.id, "user-bob")),
    ).toHaveLength(1);
    expect(
      await db.select().from(sessions).where(eq(sessions.userId, "user-bob")),
    ).toHaveLength(1);
  });

  it("enforces 5/hour per-user rate limit on DELETE /api/account", async () => {
    for (let i = 0; i < 5; i++) {
      getServerSessionMock.mockResolvedValueOnce(alice);
      const res = await accountRouteDelete(
        new Request("http://localhost:3000/api/account", {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://localhost:3000",
          },
          body: JSON.stringify({ confirmation: "NOPE" }),
        }),
      );
      expect(res.status).toBe(400);
    }

    getServerSessionMock.mockResolvedValueOnce(alice);
    const limitedRes = await accountRouteDelete(
      new Request("http://localhost:3000/api/account", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({ confirmation: "DELETE" }),
      }),
    );

    expect(limitedRes.status).toBe(429);
    expect(Number(limitedRes.headers.get("Retry-After"))).toBeGreaterThan(0);
    await expect(limitedRes.json()).resolves.toEqual({ error: "RATE_LIMITED" });

    // Alice was not deleted when rate-limited
    expect(
      await db.select().from(users).where(eq(users.id, alice.id)),
    ).toHaveLength(1);
  });
});
