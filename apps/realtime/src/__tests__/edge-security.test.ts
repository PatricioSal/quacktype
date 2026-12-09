/// <reference types="@cloudflare/vitest-plugin/types" />
import { env, SELF } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../index";
import type { RealtimeEnv } from "../env";

const TEST_ORIGIN = "http://test.local";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Realtime edge security & rate limits", () => {
  it("rejects POST /rooms and quick-match without allowed Origin (403) and when allowlist empty", async () => {
    // 1. Missing or disallowed Origin against configured allowlist -> 403 FORBIDDEN_ORIGIN
    for (const [path, method] of [
      ["/rooms", "POST"],
      ["/public/quick-match", "POST"],
    ] as const) {
      const noOrigin = await SELF.fetch(`https://realtime.test${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": "203.0.113.1",
        },
        body: JSON.stringify({ difficulty: "easy" }),
      });
      expect(noOrigin.status).toBe(403);
      expect(await noOrigin.json()).toMatchObject({ code: "FORBIDDEN_ORIGIN" });

      const evilOrigin = await SELF.fetch(`https://realtime.test${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example.com",
          "CF-Connecting-IP": "203.0.113.2",
        },
        body: JSON.stringify({ difficulty: "easy" }),
      });
      expect(evilOrigin.status).toBe(403);
      expect(await evilOrigin.json()).toMatchObject({
        code: "FORBIDDEN_ORIGIN",
      });
      expect(
        evilOrigin.headers.get("Access-Control-Allow-Origin"),
      ).toBeNull();

      const wildcardOrigin = await SELF.fetch(`https://realtime.test${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          Origin: "*",
          "CF-Connecting-IP": "203.0.113.3",
        },
        body: JSON.stringify({ difficulty: "easy" }),
      });
      expect(wildcardOrigin.status).toBe(403);
      expect(await wildcardOrigin.json()).toMatchObject({
        code: "FORBIDDEN_ORIGIN",
      });
    }

    const wsNoOrigin = await SELF.fetch(
      "https://realtime.test/rooms/ABCDEF/ws",
      {
        headers: {
          Upgrade: "websocket",
          "CF-Connecting-IP": "203.0.113.4",
        },
      },
    );
    expect(wsNoOrigin.status).toBe(403);
    expect(await wsNoOrigin.json()).toMatchObject({ code: "FORBIDDEN_ORIGIN" });

    // 2. Empty or wildcard allowlist -> fail-closed 403 ORIGIN_NOT_CONFIGURED (never "*")
    for (const badConfig of ["", "   ", undefined, "*"] as const) {
      const emptyEnv: RealtimeEnv = {
        ...env,
        REALTIME_ALLOWED_ORIGINS: badConfig,
      };

      for (const req of [
        new Request("https://realtime.test/rooms", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: TEST_ORIGIN,
            "CF-Connecting-IP": "203.0.113.5",
          },
          body: JSON.stringify({ difficulty: "easy" }),
        }),
        new Request("https://realtime.test/public/quick-match", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: TEST_ORIGIN,
            "CF-Connecting-IP": "203.0.113.5",
          },
          body: JSON.stringify({ difficulty: "easy" }),
        }),
        new Request("https://realtime.test/rooms/ABCDEF/ws", {
          headers: {
            Upgrade: "websocket",
            Origin: TEST_ORIGIN,
            "CF-Connecting-IP": "203.0.113.5",
          },
        }),
      ]) {
        const res = await worker.fetch(req, emptyEnv);
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({
          code: "ORIGIN_NOT_CONFIGURED",
        });
        expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
      }

      // GET /health and GET /public/rooms remain readable without "*" CORS header
      const healthRes = await worker.fetch(
        new Request("https://realtime.test/health", {
          headers: { Origin: TEST_ORIGIN },
        }),
        emptyEnv,
      );
      expect(healthRes.status).toBe(200);
      expect(healthRes.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }

    // 3. GET /health and GET /public/rooms stay readable without Origin, emitting CORS only for allowed origins
    const publicNoOrigin = await SELF.fetch("https://realtime.test/public/rooms");
    expect(publicNoOrigin.status).toBe(200);
    expect(
      publicNoOrigin.headers.get("Access-Control-Allow-Origin"),
    ).toBeNull();

    const publicAllowed = await SELF.fetch(
      "https://realtime.test/public/rooms",
      {
        headers: { Origin: TEST_ORIGIN },
      },
    );
    expect(publicAllowed.status).toBe(200);
    expect(publicAllowed.headers.get("Access-Control-Allow-Origin")).toBe(
      TEST_ORIGIN,
    );
  });

  it("returns 429 after ROOM_CREATE_LIMITER limit from same IP", async () => {
    const limitedIp = "203.0.113.77";
    const otherIp = "203.0.113.78";

    for (let i = 0; i < 19; i += 1) {
      const res = await SELF.fetch("https://realtime.test/rooms", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: TEST_ORIGIN,
          "CF-Connecting-IP": limitedIp,
        },
        body: JSON.stringify({ difficulty: "easy" }),
      });
      expect(res.status).toBe(201);
    }

    const twentieth = await SELF.fetch(
      "https://realtime.test/public/quick-match",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: TEST_ORIGIN,
          "CF-Connecting-IP": limitedIp,
        },
        body: JSON.stringify({ difficulty: "easy" }),
      },
    );
    expect([200, 201]).toContain(twentieth.status);

    const overCreate = await SELF.fetch("https://realtime.test/rooms", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: TEST_ORIGIN,
        "CF-Connecting-IP": limitedIp,
      },
      body: JSON.stringify({ difficulty: "easy" }),
    });
    expect(overCreate.status).toBe(429);
    expect(await overCreate.json()).toMatchObject({ code: "RATE_LIMITED" });
    expect(overCreate.headers.get("Access-Control-Allow-Origin")).toBe(
      TEST_ORIGIN,
    );

    const overQuickMatch = await SELF.fetch(
      "https://realtime.test/public/quick-match",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: TEST_ORIGIN,
          "CF-Connecting-IP": limitedIp,
        },
        body: JSON.stringify({ difficulty: "easy" }),
      },
    );
    expect(overQuickMatch.status).toBe(429);
    expect(await overQuickMatch.json()).toMatchObject({ code: "RATE_LIMITED" });

    // Different IP is unaffected
    const otherRes = await SELF.fetch("https://realtime.test/rooms", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: TEST_ORIGIN,
        "CF-Connecting-IP": otherIp,
      },
      body: JSON.stringify({ difficulty: "easy" }),
    });
    expect(otherRes.status).toBe(201);
    const { roomCode } = (await otherRes.json()) as { roomCode: string };

    // WS_CONNECT_LIMITER enforces 60/60s per IP
    const wsIp = "203.0.113.99";
    for (let i = 0; i < 60; i += 1) {
      const wsRes = await SELF.fetch(
        `https://realtime.test/rooms/${roomCode}/ws`,
        {
          headers: {
            Upgrade: "websocket",
            Origin: TEST_ORIGIN,
            "CF-Connecting-IP": wsIp,
          },
        },
      );
      expect(wsRes.status).toBe(101);
      wsRes.webSocket?.accept();
      wsRes.webSocket?.close(1000, "rate limit test cleanup");
    }

    const overWs = await SELF.fetch(
      `https://realtime.test/rooms/${roomCode}/ws`,
      {
        headers: {
          Upgrade: "websocket",
          Origin: TEST_ORIGIN,
          "CF-Connecting-IP": wsIp,
        },
      },
    );
    expect(overWs.status).toBe(429);
    expect(await overWs.json()).toMatchObject({ code: "RATE_LIMITED" });
  }, 15_000);

  it("returns 429 RATE_LIMITED on GET /public/rooms after 60 requests from same IP without affecting WS or other IPs", async () => {
    const roomsIp = "203.0.113.101";
    const otherIp = "203.0.113.102";

    for (let i = 0; i < 60; i += 1) {
      const res = await SELF.fetch("https://realtime.test/public/rooms", {
        headers: {
          Origin: TEST_ORIGIN,
          "CF-Connecting-IP": roomsIp,
        },
      });
      expect(res.status).toBe(200);
    }

    const limitedRes = await SELF.fetch("https://realtime.test/public/rooms", {
      headers: {
        Origin: TEST_ORIGIN,
        "CF-Connecting-IP": roomsIp,
      },
    });
    expect(limitedRes.status).toBe(429);
    expect(await limitedRes.json()).toMatchObject({ code: "RATE_LIMITED" });
    expect(limitedRes.headers.get("Access-Control-Allow-Origin")).toBe(
      TEST_ORIGIN,
    );

    const otherRes = await SELF.fetch("https://realtime.test/public/rooms", {
      headers: {
        "CF-Connecting-IP": otherIp,
      },
    });
    expect(otherRes.status).toBe(200);

    // Distinct `public-rooms:` key does not exhaust the WS upgrade bucket on the same IP
    const createRes = await SELF.fetch("https://realtime.test/rooms", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: TEST_ORIGIN,
        "CF-Connecting-IP": otherIp,
      },
      body: JSON.stringify({ difficulty: "easy" }),
    });
    expect(createRes.status).toBe(201);
    const { roomCode } = (await createRes.json()) as { roomCode: string };

    const wsRes = await SELF.fetch(
      `https://realtime.test/rooms/${roomCode}/ws`,
      {
        headers: {
          Upgrade: "websocket",
          Origin: TEST_ORIGIN,
          "CF-Connecting-IP": roomsIp,
        },
      },
    );
    expect(wsRes.status).toBe(101);
    wsRes.webSocket?.accept();
    wsRes.webSocket?.close(1000, "public-rooms isolation cleanup");
  }, 15_000);

  it("fetch error boundary returns JSON 500", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const brokenLobbyNamespace = {
      ...env.LOBBY_DIRECTORY,
      idFromName: () => {
        throw new Error("Simulated DO namespace failure");
      },
    } as unknown as RealtimeEnv["LOBBY_DIRECTORY"];

    const brokenEnv: RealtimeEnv = {
      ...env,
      LOBBY_DIRECTORY: brokenLobbyNamespace,
    };

    const res = await worker.fetch(
      new Request("https://realtime.test/public/rooms", {
        headers: { Origin: TEST_ORIGIN },
      }),
      brokenEnv,
    );

    expect(res.status).toBe(500);
    expect(res.headers.get("Content-Type")).toContain("application/json");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(TEST_ORIGIN);
    expect(res.headers.get("Vary")).toBe("Origin");
    expect(await res.json()).toEqual({ error: "INTERNAL_ERROR" });
    expect(errorSpy).toHaveBeenCalled();
  });

  it("fetch error boundary catches async RoomDO stub.fetch rejection on WS upgrade and returns JSON 500 with CORS", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const brokenRoomsNamespace = {
      ...env.ROOMS,
      idFromName: (name: string) => env.ROOMS.idFromName(name),
      get: () =>
        ({
          fetch: async () => {
            throw new Error("Async RoomDO failure");
          },
        }) as unknown as ReturnType<RealtimeEnv["ROOMS"]["get"]>,
    } as unknown as RealtimeEnv["ROOMS"];

    const brokenEnv: RealtimeEnv = {
      ...env,
      ROOMS: brokenRoomsNamespace,
    };

    const res = await worker.fetch(
      new Request("https://realtime.test/rooms/ABCDEF/ws", {
        headers: {
          Upgrade: "websocket",
          Origin: TEST_ORIGIN,
          "CF-Connecting-IP": "203.0.113.120",
        },
      }),
      brokenEnv,
    );

    expect(res.status).toBe(500);
    expect(res.headers.get("Content-Type")).toContain("application/json");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(TEST_ORIGIN);
    expect(res.headers.get("Vary")).toBe("Origin");
    expect(await res.json()).toEqual({ error: "INTERNAL_ERROR" });
    expect(errorSpy).toHaveBeenCalled();
  });
});
