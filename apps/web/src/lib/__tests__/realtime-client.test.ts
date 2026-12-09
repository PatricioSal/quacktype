import { afterEach, describe, expect, it, vi } from "vitest";
import {
  RealtimeClientError,
  buildRoomWebSocketUrl,
  createPrivateRoom,
  fetchRealtimeAuthToken,
  getRealtimeBaseUrl,
  listPublicRooms,
  requestQuickMatch,
} from "../realtime-client";

describe("getRealtimeBaseUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("defaults to http://127.0.0.1:8787 in non-production when unset", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_URL", "");
    expect(getRealtimeBaseUrl()).toBe("http://127.0.0.1:8787");
    expect(getRealtimeBaseUrl(undefined)).toBe("http://127.0.0.1:8787");
    expect(getRealtimeBaseUrl(null)).toBe("http://127.0.0.1:8787");
    expect(getRealtimeBaseUrl("   ")).toBe("http://127.0.0.1:8787");
  });

  it("returns null in production when unset", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_URL", "");
    expect(getRealtimeBaseUrl()).toBeNull();
    expect(getRealtimeBaseUrl(undefined)).toBeNull();
    expect(getRealtimeBaseUrl(null)).toBeNull();
    expect(getRealtimeBaseUrl("")).toBeNull();
  });

  it("reads NEXT_PUBLIC_REALTIME_URL by default when envUrl is omitted", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_URL", "https://rt.typingarena.dev/");
    expect(getRealtimeBaseUrl()).toBe("https://rt.typingarena.dev");
  });

  it("returns configured URL with trailing slashes stripped", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(getRealtimeBaseUrl("https://rt.example.com/")).toBe(
      "https://rt.example.com",
    );
    expect(getRealtimeBaseUrl("  https://rt.example.com///  ")).toBe(
      "https://rt.example.com",
    );
  });

  it("returns null for invalid or non-http(s) URLs", () => {
    expect(getRealtimeBaseUrl("javascript:alert(1)")).toBeNull();
    expect(getRealtimeBaseUrl("ftp://rt.example.com")).toBeNull();
  });
});

describe("buildRoomWebSocketUrl", () => {
  it("converts https to wss and normalizes roomCode", () => {
    expect(buildRoomWebSocketUrl("https://rt.example.com/", "ab2c3d")).toBe(
      "wss://rt.example.com/rooms/AB2C3D/ws",
    );
  });

  it("converts http to ws and trims roomCode whitespace", () => {
    expect(buildRoomWebSocketUrl("http://127.0.0.1:8787", " ab2c3d ")).toBe(
      "ws://127.0.0.1:8787/rooms/AB2C3D/ws",
    );
  });

  it("throws RealtimeClientError for invalid baseUrl or empty roomCode", () => {
    expect(() => buildRoomWebSocketUrl("javascript:alert(1)", "AB2C3D")).toThrow(
      RealtimeClientError,
    );
    expect(() => buildRoomWebSocketUrl("https://rt.example.com", "   ")).toThrow(
      RealtimeClientError,
    );
  });
});

describe("realtime REST client methods", () => {
  it("createPrivateRoom posts difficulty and validates CreateRoomResponse", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          roomCode: "AB2C3D",
          inviteUrl: "/room/AB2C3D",
          visibility: "private",
          difficulty: "medium",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await createPrivateRoom(
      "https://rt.example.com/",
      "medium",
      mockFetch,
    );

    expect(mockFetch).toHaveBeenCalledWith("https://rt.example.com/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ difficulty: "medium" }),
    });
    expect(res).toEqual({
      roomCode: "AB2C3D",
      inviteUrl: "/room/AB2C3D",
      visibility: "private",
      difficulty: "medium",
    });
  });

  it("requestQuickMatch posts difficulty and validates QuickMatchResponse", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          roomCode: "CD4E5F",
          inviteUrl: "/room/CD4E5F",
          visibility: "public",
          difficulty: "hard",
          created: true,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await requestQuickMatch(
      "http://127.0.0.1:8787",
      "hard",
      mockFetch,
    );

    expect(mockFetch).toHaveBeenCalledWith(
      "http://127.0.0.1:8787/public/quick-match",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ difficulty: "hard" }),
      },
    );
    expect(res).toEqual({
      roomCode: "CD4E5F",
      inviteUrl: "/room/CD4E5F",
      visibility: "public",
      difficulty: "hard",
      created: true,
    });
  });

  it("listPublicRooms fetches and validates PublicRoomsResponse", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          rooms: [
            {
              roomCode: "GH6J7K",
              difficulty: "easy",
              playerCount: 2,
              maxPlayers: 4,
              status: "waiting",
              createdAt: 1_765_000_000_000,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await listPublicRooms("https://rt.example.com/", mockFetch);

    expect(mockFetch).toHaveBeenCalledWith(
      "https://rt.example.com/public/rooms",
      { method: "GET" },
    );
    expect(res.rooms).toHaveLength(1);
    expect(res.rooms[0]?.roomCode).toBe("GH6J7K");
  });

  it("throws RealtimeClientError with status and code on non-2xx responses", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: "LOBBY_CAPACITY_REACHED",
          message: "Too many active public rooms",
        }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      ),
    );

    await expect(
      requestQuickMatch("https://rt.example.com", "easy", mockFetch),
    ).rejects.toMatchObject({
      name: "RealtimeClientError",
      status: 503,
      code: "LOBBY_CAPACITY_REACHED",
      message: "Too many active public rooms",
    });
  });

  it("throws RealtimeClientError when response payload fails Zod schema validation", async () => {
    const invalidCreateFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ roomCode: "BAD", visibility: "public" }), {
        status: 200,
      }),
    );

    await expect(
      createPrivateRoom("https://rt.example.com", "easy", invalidCreateFetch),
    ).rejects.toBeInstanceOf(RealtimeClientError);

    const invalidListFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ rooms: "not-an-array" }), {
        status: 200,
      }),
    );

    await expect(
      listPublicRooms("https://rt.example.com", invalidListFetch),
    ).rejects.toBeInstanceOf(RealtimeClientError);
  });
});

describe("fetchRealtimeAuthToken", () => {
  it("returns parsed token on 200", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          token: "header.payload.signature",
          expiresAt: 1_765_000_600_000,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const token = await fetchRealtimeAuthToken(mockFetch);

    expect(mockFetch).toHaveBeenCalledWith("/api/realtime/token", {
      method: "POST",
      credentials: "same-origin",
    });
    expect(token).toEqual({
      token: "header.payload.signature",
      expiresAt: 1_765_000_600_000,
    });
  });

  it("returns null on 401 so guests can proceed seamlessly", async () => {
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "UNAUTHORIZED" }), { status: 401 }),
      );

    await expect(fetchRealtimeAuthToken(mockFetch)).resolves.toBeNull();
  });

  it("throws RealtimeClientError on 503 and 500 server errors", async () => {
    const mockFetch503 = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: "REALTIME_AUTH_NOT_CONFIGURED" }),
        { status: 503 },
      ),
    );

    await expect(fetchRealtimeAuthToken(mockFetch503)).rejects.toMatchObject({
      name: "RealtimeClientError",
      status: 503,
      code: "REALTIME_AUTH_NOT_CONFIGURED",
    });

    const mockFetch500 = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("Internal Server Error", { status: 500 }));

    await expect(fetchRealtimeAuthToken(mockFetch500)).rejects.toMatchObject({
      name: "RealtimeClientError",
      status: 500,
    });
  });
});
