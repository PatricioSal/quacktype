// @vitest-environment node
import {
  REALTIME_JWT_TTL_SECONDS,
  RealtimeTokenResponseSchema,
  verifyRealtimeJwt,
} from "@typing-game/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthenticatedUser } from "@/lib/session";
import {
  getRealtimeJwtSecret,
  handleRealtimeTokenRequest,
} from "@/lib/realtime-token-service";
import { POST as tokenRoutePost } from "../route";

const getServerSessionMock = vi.fn<
  (reqHeaders?: Headers) => Promise<AuthenticatedUser | null>
>(async () => null);

vi.mock("@/lib/session", () => ({
  getServerSession: (reqHeaders?: Headers) => getServerSessionMock(reqHeaders),
}));

const TEST_SECRET = "test-realtime-jwt-secret-32-chars-minimum";
const BASE_NOW_SEC = 1_765_000_000;

const ALICE: AuthenticatedUser = {
  id: "user-alice",
  email: "alice@example.com",
  displayName: "Alice",
  image: null,
  plan: "free",
  role: "user",
};

const ADMIN_OWNER: AuthenticatedUser = {
  id: "user-owner",
  email: "owner@example.com",
  displayName: "Patricio",
  image: null,
  plan: "pro",
  role: "admin",
};

describe("getRealtimeJwtSecret", () => {
  it("returns trimmed REALTIME_JWT_SECRET when set and null when missing or blank without falling back", () => {
    expect(
      getRealtimeJwtSecret({
        REALTIME_JWT_SECRET: "  realtime-secret-value  ",
      }),
    ).toBe("realtime-secret-value");

    expect(
      getRealtimeJwtSecret({
        REALTIME_JWT_SECRET: "   ",
        BETTER_AUTH_SECRET: "better-auth-secret",
        SINGLEPLAYER_SIGNING_SECRET: "singleplayer-secret",
      }),
    ).toBeNull();

    expect(
      getRealtimeJwtSecret({
        BETTER_AUTH_SECRET: "better-auth-secret",
      }),
    ).toBeNull();

    expect(getRealtimeJwtSecret({})).toBeNull();

    expect(
      getRealtimeJwtSecret({
        NODE_ENV: "production",
        REALTIME_JWT_SECRET: "short-secret-31-chars-123456789",
      }),
    ).toBeNull();
    expect(
      getRealtimeJwtSecret({
        NODE_ENV: "production",
        REALTIME_JWT_SECRET: "b".repeat(32),
      }),
    ).toBe("b".repeat(32));
  });
});

describe("handleRealtimeTokenRequest", () => {
  it("returns 401 UNAUTHORIZED when session is null", async () => {
    const res = await handleRealtimeTokenRequest({
      session: null,
      jwtSecret: TEST_SECRET,
      nowSec: BASE_NOW_SEC,
    });

    expect(res).toEqual({
      status: 401,
      body: { error: "UNAUTHORIZED" },
    });
  });

  it("returns 503 REALTIME_AUTH_NOT_CONFIGURED when jwtSecret is missing or blank", async () => {
    for (const jwtSecret of [null, undefined, "", "   "]) {
      const res = await handleRealtimeTokenRequest({
        session: ALICE,
        jwtSecret,
        nowSec: BASE_NOW_SEC,
      });

      expect(res).toEqual({
        status: 503,
        body: { error: "REALTIME_AUTH_NOT_CONFIGURED" },
      });
    }
  });

  it("mints a 10-minute HS256 JWT with expected claims and expiresAt for an authenticated user", async () => {
    const res = await handleRealtimeTokenRequest({
      session: ALICE,
      jwtSecret: `  ${TEST_SECRET}  `,
      nowSec: BASE_NOW_SEC,
    });

    expect(res.status).toBe(200);
    if (res.status !== 200) throw new Error("Expected 200");

    const parsed = RealtimeTokenResponseSchema.parse(res.body);
    const claims = await verifyRealtimeJwt(parsed.token, TEST_SECRET, {
      nowSec: BASE_NOW_SEC,
    });

    expect(claims).toEqual({
      sub: ALICE.id,
      name: ALICE.displayName,
      isGuest: false,
      plan: ALICE.plan,
      role: ALICE.role,
      iat: BASE_NOW_SEC,
      exp: BASE_NOW_SEC + REALTIME_JWT_TTL_SECONDS,
    });
    expect(claims!.exp - claims!.iat).toBe(600);
    expect(parsed.expiresAt).toBe(claims!.exp * 1000);
  });

  it("preserves pro plan and admin role in minted JWT claims", async () => {
    const res = await handleRealtimeTokenRequest({
      session: ADMIN_OWNER,
      jwtSecret: TEST_SECRET,
      nowSec: BASE_NOW_SEC,
    });

    expect(res.status).toBe(200);
    if (res.status !== 200) throw new Error("Expected 200");

    const claims = await verifyRealtimeJwt(res.body.token, TEST_SECRET, {
      nowSec: BASE_NOW_SEC,
    });

    expect(claims).toMatchObject({
      sub: ADMIN_OWNER.id,
      name: ADMIN_OWNER.displayName,
      isGuest: false,
      plan: "pro",
      role: "admin",
    });
  });

  it("includes cyberDuckUnlocked: true only when entitled", async () => {
    const entitled = await handleRealtimeTokenRequest({
      session: ALICE,
      jwtSecret: TEST_SECRET,
      cyberDuckUnlocked: true,
      nowSec: BASE_NOW_SEC,
    });
    expect(entitled.status).toBe(200);
    if (entitled.status !== 200) throw new Error("Expected 200");
    const entitledClaims = await verifyRealtimeJwt(
      entitled.body.token,
      TEST_SECRET,
      { nowSec: BASE_NOW_SEC },
    );
    expect(entitledClaims?.cyberDuckUnlocked).toBe(true);

    const locked = await handleRealtimeTokenRequest({
      session: ALICE,
      jwtSecret: TEST_SECRET,
      cyberDuckUnlocked: false,
      nowSec: BASE_NOW_SEC,
    });
    expect(locked.status).toBe(200);
    if (locked.status !== 200) throw new Error("Expected 200");
    const lockedClaims = await verifyRealtimeJwt(
      locked.body.token,
      TEST_SECRET,
      { nowSec: BASE_NOW_SEC },
    );
    expect(lockedClaims?.cyberDuckUnlocked).toBeUndefined();
  });
});

describe("POST /api/realtime/token route handler", () => {
  const originalRealtimeSecret = process.env.REALTIME_JWT_SECRET;

  beforeEach(() => {
    getServerSessionMock.mockReset();
    getServerSessionMock.mockResolvedValue(null);
    delete process.env.REALTIME_JWT_SECRET;
  });

  afterEach(() => {
    if (originalRealtimeSecret === undefined) {
      delete process.env.REALTIME_JWT_SECRET;
    } else {
      process.env.REALTIME_JWT_SECRET = originalRealtimeSecret;
    }
  });

  it("returns 401 UNAUTHORIZED with Cache-Control: no-store for unauthenticated callers", async () => {
    process.env.REALTIME_JWT_SECRET = TEST_SECRET;
    getServerSessionMock.mockResolvedValueOnce(null);

    const req = new Request("http://localhost:3000/api/realtime/token", {
      method: "POST",
      headers: { cookie: "guest=1" },
    });
    const res = await tokenRoutePost(req);

    expect(getServerSessionMock).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "UNAUTHORIZED" });
  });

  it("returns 503 REALTIME_AUTH_NOT_CONFIGURED when REALTIME_JWT_SECRET is missing or blank", async () => {
    getServerSessionMock.mockResolvedValueOnce(ALICE);
    process.env.REALTIME_JWT_SECRET = "   ";

    const req = new Request("http://localhost:3000/api/realtime/token", {
      method: "POST",
    });
    const res = await tokenRoutePost(req);

    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "REALTIME_AUTH_NOT_CONFIGURED" });
  });

  it("returns 200 { token, expiresAt } with Cache-Control: no-store and valid HS256 JWT for authenticated users", async () => {
    getServerSessionMock.mockResolvedValueOnce(ALICE);
    process.env.REALTIME_JWT_SECRET = TEST_SECRET;

    const req = new Request("http://localhost:3000/api/realtime/token", {
      method: "POST",
    });
    const res = await tokenRoutePost(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");

    const json = await res.json();
    const parsed = RealtimeTokenResponseSchema.parse(json);

    const claims = await verifyRealtimeJwt(parsed.token, TEST_SECRET);
    expect(claims).not.toBeNull();
    expect(claims).toMatchObject({
      sub: ALICE.id,
      name: ALICE.displayName,
      isGuest: false,
      plan: ALICE.plan,
      role: ALICE.role,
    });
    expect(claims!.exp - claims!.iat).toBe(600);
    expect(parsed.expiresAt).toBe(claims!.exp * 1000);
  });
});
