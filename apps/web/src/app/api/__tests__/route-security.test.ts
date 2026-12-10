// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppDatabase } from "@/db";
import { schema, users } from "@/db/schema";
import type { AuthenticatedUser } from "@/lib/session";
import { POST as billingCheckoutRoutePost } from "../billing/checkout/route";
import { POST as billingConfirmRoutePost } from "../billing/confirm/route";
import { POST as billingWebhookRoutePost } from "../billing/webhook/route";
import {
  DELETE as friendRouteDelete,
  GET as friendRouteGet,
  PATCH as friendRoutePatch,
} from "../friends/[userId]/route";
import {
  GET as friendsRouteGet,
  POST as friendsRoutePost,
} from "../friends/route";
import { POST as settleRoutePost } from "../internal/matches/settle/route";
import { GET as leaderboardRouteGet } from "../leaderboard/route";
import { GET as playerProfileRouteGet } from "../players/[userId]/route";
import { GET as playersSearchRouteGet } from "../players/route";
import { PUT as preferencesRoutePut } from "../preferences/route";
import { GET as profileRouteGet } from "../profile/route";
import { POST as realtimeTokenRoutePost } from "../realtime/token/route";
import { POST as singleplayerBeginRoutePost } from "../singleplayer/begin/route";
import { POST as singleplayerFinishRoutePost } from "../singleplayer/finish/route";
import { POST as singleplayerStartRoutePost } from "../singleplayer/start/route";

let activeRouteDb: AppDatabase | null = null;
let shouldThrowDb = false;
const getServerSessionMock = vi.fn<
  (reqHeaders?: Headers) => Promise<AuthenticatedUser | null>
>(async () => null);

vi.mock("@/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/db")>();
  return {
    ...actual,
    hasDatabaseUrl: () => activeRouteDb !== null || shouldThrowDb,
    getDb: () => {
      if (shouldThrowDb) {
        throw new Error("Simulated unexpected database failure");
      }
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
  "../../../../drizzle",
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

describe("Custom API route guards, rate limits, and error boundaries", () => {
  let client: PGlite;
  let db: AppDatabase;
  let alice: AuthenticatedUser;
  const originalSigningSecret = process.env.SINGLEPLAYER_SIGNING_SECRET;
  const originalRealtimeSecret = process.env.REALTIME_JWT_SECRET;

  beforeEach(async () => {
    client = new PGlite();
    await applyGeneratedMigrations(client);
    db = drizzle(client, { schema }) as unknown as AppDatabase;
    activeRouteDb = db;
    shouldThrowDb = false;
    getServerSessionMock.mockReset();
    getServerSessionMock.mockResolvedValue(null);

    await db.insert(users).values({
      id: "user-alice",
      name: "Alice",
      email: "alice@example.com",
      displayName: "Alice",
      image: null,
      plan: "free",
      role: "user",
    });
    alice = {
      id: "user-alice",
      email: "alice@example.com",
      displayName: "Alice",
      image: null,
      plan: "free",
      role: "user",
    };

    process.env.SINGLEPLAYER_SIGNING_SECRET =
      "test-singleplayer-signing-secret-32-chars";
    process.env.REALTIME_JWT_SECRET =
      "test-realtime-jwt-secret-32-chars-minimum";
  });

  afterEach(async () => {
    activeRouteDb = null;
    shouldThrowDb = false;
    vi.restoreAllMocks();
    await client.close();
    if (originalSigningSecret === undefined) {
      delete process.env.SINGLEPLAYER_SIGNING_SECRET;
    } else {
      process.env.SINGLEPLAYER_SIGNING_SECRET = originalSigningSecret;
    }
    if (originalRealtimeSecret === undefined) {
      delete process.env.REALTIME_JWT_SECRET;
    } else {
      process.env.REALTIME_JWT_SECRET = originalRealtimeSecret;
    }
  });

  it("rejects cross-origin requests with 403 on preferences PUT, singleplayer start/begin/finish, and realtime token, but NOT on internal settle", async () => {
    const cases: Array<{
      label: string;
      call: () => Promise<Response>;
    }> = [
      {
        label: "PUT /api/preferences",
        call: () =>
          preferencesRoutePut(
            new Request("http://localhost:3000/api/preferences", {
              method: "PUT",
              headers: { Origin: "https://evil.example" },
              body: JSON.stringify({ displayName: "Alice" }),
            }),
          ),
      },
      {
        label: "POST /api/singleplayer/start",
        call: () =>
          singleplayerStartRoutePost(
            new Request("http://localhost:3000/api/singleplayer/start", {
              method: "POST",
              headers: { Origin: "https://evil.example" },
              body: JSON.stringify({ difficulty: "easy" }),
            }),
          ),
      },
      {
        label: "POST /api/singleplayer/begin",
        call: () =>
          singleplayerBeginRoutePost(
            new Request("http://localhost:3000/api/singleplayer/begin", {
              method: "POST",
              headers: { "Sec-Fetch-Site": "cross-site" },
              body: JSON.stringify({ token: "x" }),
            }),
          ),
      },
      {
        label: "POST /api/singleplayer/finish",
        call: () =>
          singleplayerFinishRoutePost(
            new Request("http://localhost:3000/api/singleplayer/finish", {
              method: "POST",
              headers: { "Sec-Fetch-Site": "same-site" },
              body: JSON.stringify({ token: "x" }),
            }),
          ),
      },
      {
        label: "POST /api/realtime/token",
        call: () =>
          realtimeTokenRoutePost(
            new Request("http://localhost:3000/api/realtime/token", {
              method: "POST",
              headers: { Origin: "https://evil.example" },
            }),
          ),
      },
      {
        label: "POST /api/friends",
        call: () =>
          friendsRoutePost(
            new Request("http://localhost:3000/api/friends", {
              method: "POST",
              headers: { Origin: "https://evil.example" },
              body: JSON.stringify({ targetUserId: "user-bob" }),
            }),
          ),
      },
      {
        label: "PATCH /api/friends/[userId]",
        call: () =>
          friendRoutePatch(
            new Request("http://localhost:3000/api/friends/user-bob", {
              method: "PATCH",
              headers: { "Sec-Fetch-Site": "cross-site" },
              body: JSON.stringify({ action: "accept" }),
            }),
            { params: Promise.resolve({ userId: "user-bob" }) },
          ),
      },
      {
        label: "DELETE /api/friends/[userId]",
        call: () =>
          friendRouteDelete(
            new Request("http://localhost:3000/api/friends/user-bob", {
              method: "DELETE",
              headers: { Origin: "https://evil.example" },
            }),
            { params: Promise.resolve({ userId: "user-bob" }) },
          ),
      },
    ];

    for (const c of cases) {
      getServerSessionMock.mockResolvedValue(alice);
      const res = await c.call();
      expect(res.status, c.label).toBe(403);
      await expect(res.json()).resolves.toEqual({ error: "FORBIDDEN_ORIGIN" });
    }

    // Internal HMAC settle route does NOT enforce same-origin checks
    const settleRes = await settleRoutePost(
      new Request("http://localhost:3000/api/internal/matches/settle", {
        method: "POST",
        headers: { Origin: "https://worker.internal.example" },
        body: "{}",
      }),
    );
    expect(settleRes.status).not.toBe(403);

    // Billing checkout & confirm enforce same-origin; Stripe webhook does NOT enforce same-origin
    getServerSessionMock.mockResolvedValue(alice);
    const checkoutForbidden = await billingCheckoutRoutePost(
      new Request("http://localhost:3000/api/billing/checkout", {
        method: "POST",
        headers: { Origin: "https://evil.example" },
        body: JSON.stringify({ kind: "supporter_pack" }),
      }),
    );
    expect(checkoutForbidden.status).toBe(403);

    const confirmForbidden = await billingConfirmRoutePost(
      new Request("http://localhost:3000/api/billing/confirm", {
        method: "POST",
        headers: { Origin: "https://evil.example" },
        body: JSON.stringify({ sessionId: "cs_test_123" }),
      }),
    );
    expect(confirmForbidden.status).toBe(403);

    const webhookExternal = await billingWebhookRoutePost(
      new Request("http://localhost:3000/api/billing/webhook", {
        method: "POST",
        headers: { Origin: "https://stripe.com" },
        body: "{}",
      }),
    );
    expect(webhookExternal.status).not.toBe(403);

    const oversizedWebhook = await billingWebhookRoutePost(
      new Request("http://localhost:3000/api/billing/webhook", {
        method: "POST",
        body: "x".repeat(270_000),
      }),
    );
    expect(oversizedWebhook.status).toBe(413);
    await expect(oversizedWebhook.json()).resolves.toEqual({
      error: "PAYLOAD_TOO_LARGE",
    });
  });

  it("enforces 10/min per-user rate limit on POST /api/billing/checkout", async () => {
    getServerSessionMock.mockResolvedValue(alice);

    for (let i = 0; i < 10; i++) {
      const res = await billingCheckoutRoutePost(
        new Request("http://localhost:3000/api/billing/checkout", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://localhost:3000",
          },
          body: JSON.stringify({}),
        }),
      );
      expect(res.status).toBe(400);
    }

    const limitedRes = await billingCheckoutRoutePost(
      new Request("http://localhost:3000/api/billing/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({}),
      }),
    );
    expect(limitedRes.status).toBe(429);
  });

  it("enforces 30/min per-user rate limit on singleplayer start/begin/finish and realtime token", async () => {
    getServerSessionMock.mockResolvedValue(alice);

    for (let i = 0; i < 30; i++) {
      const res = await singleplayerStartRoutePost(
        new Request("http://localhost:3000/api/singleplayer/start", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://localhost:3000",
          },
          body: JSON.stringify({ difficulty: "easy" }),
        }),
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
    }

    const start429 = await singleplayerStartRoutePost(
      new Request("http://localhost:3000/api/singleplayer/start", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({ difficulty: "easy" }),
      }),
    );
    expect(start429.status).toBe(429);
    expect(Number(start429.headers.get("Retry-After"))).toBeGreaterThan(0);
    await expect(start429.json()).resolves.toEqual({ error: "RATE_LIMITED" });

    // Realtime token has its own 30/min bucket
    for (let i = 0; i < 30; i++) {
      const res = await realtimeTokenRoutePost(
        new Request("http://localhost:3000/api/realtime/token", {
          method: "POST",
          headers: { Origin: "http://localhost:3000" },
        }),
      );
      expect(res.status).toBe(200);
    }

    const token429 = await realtimeTokenRoutePost(
      new Request("http://localhost:3000/api/realtime/token", {
        method: "POST",
        headers: { Origin: "http://localhost:3000" },
      }),
    );
    expect(token429.status).toBe(429);
    expect(Number(token429.headers.get("Retry-After"))).toBeGreaterThan(0);
    await expect(token429.json()).resolves.toEqual({ error: "RATE_LIMITED" });

    // Singleplayer begin & finish also enforce 30/min
    for (let i = 0; i < 30; i++) {
      const beginRes = await singleplayerBeginRoutePost(
        new Request("http://localhost:3000/api/singleplayer/begin", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://localhost:3000",
          },
          body: JSON.stringify({}),
        }),
      );
      expect(beginRes.status).toBe(400);

      const finishRes = await singleplayerFinishRoutePost(
        new Request("http://localhost:3000/api/singleplayer/finish", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://localhost:3000",
          },
          body: JSON.stringify({}),
        }),
      );
      expect(finishRes.status).toBe(400);
    }

    const begin429 = await singleplayerBeginRoutePost(
      new Request("http://localhost:3000/api/singleplayer/begin", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({}),
      }),
    );
    expect(begin429.status).toBe(429);

    const finish429 = await singleplayerFinishRoutePost(
      new Request("http://localhost:3000/api/singleplayer/finish", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({}),
      }),
    );
    expect(finish429.status).toBe(429);
  });

  it("enforces 60/min per-user on PUT /api/preferences and GET /api/profile, and 60/min per-IP on GET /api/leaderboard", async () => {
    getServerSessionMock.mockResolvedValue(alice);

    for (let i = 0; i < 60; i++) {
      const prefRes = await preferencesRoutePut(
        new Request("http://localhost:3000/api/preferences", {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://localhost:3000",
          },
          body: JSON.stringify({ displayName: "Alice" }),
        }),
      );
      expect(prefRes.status).toBe(200);
      expect(prefRes.headers.get("cache-control")).toBe("no-store");

      const profRes = await profileRouteGet(
        new Request("http://localhost:3000/api/profile", { method: "GET" }),
      );
      expect(profRes.status).toBe(200);
      expect(profRes.headers.get("cache-control")).toBe("no-store");

      const lbRes = await leaderboardRouteGet(
        new Request("http://localhost:3000/api/leaderboard", {
          method: "GET",
          headers: {
            "x-vercel-forwarded-for": "198.51.100.42, 10.0.0.1",
          },
        }),
      );
      expect(lbRes.status).toBe(200);
    }

    const pref429 = await preferencesRoutePut(
      new Request("http://localhost:3000/api/preferences", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({ displayName: "Alice" }),
      }),
    );
    expect(pref429.status).toBe(429);
    await expect(pref429.json()).resolves.toEqual({ error: "RATE_LIMITED" });

    const prof429 = await profileRouteGet(
      new Request("http://localhost:3000/api/profile", { method: "GET" }),
    );
    expect(prof429.status).toBe(429);
    await expect(prof429.json()).resolves.toEqual({ error: "RATE_LIMITED" });

    const lb429 = await leaderboardRouteGet(
      new Request("http://localhost:3000/api/leaderboard", {
        method: "GET",
        headers: {
          "x-vercel-forwarded-for": "198.51.100.42",
        },
      }),
    );
    expect(lb429.status).toBe(429);
    await expect(lb429.json()).resolves.toEqual({ error: "RATE_LIMITED" });

    // Different IP is still allowed on leaderboard
    const otherIpRes = await leaderboardRouteGet(
      new Request("http://localhost:3000/api/leaderboard", {
        method: "GET",
        headers: {
          "x-real-ip": "198.51.100.99",
        },
      }),
    );
    expect(otherIpRes.status).toBe(200);
  });

  it("returns JSON 500 INTERNAL_ERROR via route error boundary when a handler throws unexpectedly", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    shouldThrowDb = true;
    getServerSessionMock.mockResolvedValue(alice);

    const res = await profileRouteGet(
      new Request("http://localhost:3000/api/profile", { method: "GET" }),
    );
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "INTERNAL_ERROR" });
  });

  it("enforces 30/min per-IP rate limit on GET /api/players and 60/min per-IP on GET /api/players/[userId] with Cache-Control: no-store", async () => {
    for (let i = 0; i < 30; i++) {
      const searchRes = await playersSearchRouteGet(
        new Request("http://localhost:3000/api/players?q=Alice", {
          method: "GET",
          headers: { "x-vercel-forwarded-for": "198.51.100.77" },
        }),
      );
      expect(searchRes.status).toBe(200);
      expect(searchRes.headers.get("cache-control")).toBe("no-store");
    }

    const search429 = await playersSearchRouteGet(
      new Request("http://localhost:3000/api/players?q=Alice", {
        method: "GET",
        headers: { "x-vercel-forwarded-for": "198.51.100.77" },
      }),
    );
    expect(search429.status).toBe(429);
    expect(Number(search429.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(search429.headers.get("cache-control")).toBe("no-store");
    await expect(search429.json()).resolves.toEqual({ error: "RATE_LIMITED" });

    for (let i = 0; i < 60; i++) {
      const profileRes = await playerProfileRouteGet(
        new Request("http://localhost:3000/api/players/user-alice", {
          method: "GET",
          headers: { "x-vercel-forwarded-for": "198.51.100.78" },
        }),
        { params: Promise.resolve({ userId: "user-alice" }) },
      );
      expect(profileRes.status).toBe(200);
      expect(profileRes.headers.get("cache-control")).toBe("no-store");
    }

    const profile429 = await playerProfileRouteGet(
      new Request("http://localhost:3000/api/players/user-alice", {
        method: "GET",
        headers: { "x-vercel-forwarded-for": "198.51.100.78" },
      }),
      { params: Promise.resolve({ userId: "user-alice" }) },
    );
    expect(profile429.status).toBe(429);
    expect(Number(profile429.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(profile429.headers.get("cache-control")).toBe("no-store");
    await expect(profile429.json()).resolves.toEqual({
      error: "RATE_LIMITED",
    });

    // Different IP is still allowed on both endpoints
    const otherSearchRes = await playersSearchRouteGet(
      new Request("http://localhost:3000/api/players?q=Alice", {
        method: "GET",
        headers: { "x-real-ip": "198.51.100.99" },
      }),
    );
    expect(otherSearchRes.status).toBe(200);

    const otherProfileRes = await playerProfileRouteGet(
      new Request("http://localhost:3000/api/players/user-alice", {
        method: "GET",
        headers: { "x-real-ip": "198.51.100.99" },
      }),
      { params: Promise.resolve({ userId: "user-alice" }) },
    );
    expect(otherProfileRes.status).toBe(200);
  });

  it("enforces 60/min read and 30/min write per-user rate limits on /api/friends endpoints with Cache-Control: no-store", async () => {
    getServerSessionMock.mockResolvedValue(alice);

    for (let i = 0; i < 60; i++) {
      const listRes = await friendsRouteGet(
        new Request("http://localhost:3000/api/friends", { method: "GET" }),
      );
      expect(listRes.status).toBe(200);
      expect(listRes.headers.get("cache-control")).toBe("no-store");
    }

    const read429 = await friendRouteGet(
      new Request("http://localhost:3000/api/friends/user-bob", {
        method: "GET",
      }),
      { params: Promise.resolve({ userId: "user-bob" }) },
    );
    expect(read429.status).toBe(429);
    expect(Number(read429.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(read429.headers.get("cache-control")).toBe("no-store");

    for (let i = 0; i < 30; i++) {
      const writeRes = await friendsRoutePost(
        new Request("http://localhost:3000/api/friends", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://localhost:3000",
          },
          body: JSON.stringify({ targetUserId: "user-nonexistent" }),
        }),
      );
      expect(writeRes.status).toBe(404);
      expect(writeRes.headers.get("cache-control")).toBe("no-store");
    }

    const write429 = await friendRouteDelete(
      new Request("http://localhost:3000/api/friends/user-bob", {
        method: "DELETE",
        headers: { Origin: "http://localhost:3000" },
      }),
      { params: Promise.resolve({ userId: "user-bob" }) },
    );
    expect(write429.status).toBe(429);
    expect(Number(write429.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(write429.headers.get("cache-control")).toBe("no-store");
    await expect(write429.json()).resolves.toEqual({ error: "RATE_LIMITED" });
  });
});
