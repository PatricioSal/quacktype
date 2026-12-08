import { describe, expect, it } from "vitest";
import {
  ClientWsMessageSchema,
  CreateRoomRequestSchema,
  CreateRoomResponseSchema,
  InternalSettlementRequestSchema,
  InternalSettlementResponseSchema,
  MAX_PLAYERS,
  PACER_BOT_SPEEDS,
  PublicRoomSummarySchema,
  PublicRoomsResponseSchema,
  QuickMatchRequestSchema,
  QuickMatchResponseSchema,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  RoomCodeSchema,
  RoomSnapshotSchema,
  ServerWsMessageSchema,
  WS_CLOSE_CODES,
  WS_RATE_LIMIT_PER_SEC,
  generateRoomCode,
  normalizeRoomCode,
} from "../multiplayer";

describe("Multiplayer constants and room code helpers", () => {
  it("defines MAX_PLAYERS = 4, rate limit, pacer speeds, and close codes", () => {
    expect(MAX_PLAYERS).toBe(4);
    expect(ROOM_CODE_LENGTH).toBe(6);
    expect(WS_RATE_LIMIT_PER_SEC).toBe(10);
    expect(PACER_BOT_SPEEDS).toEqual([50, 80, 110]);
    expect(WS_CLOSE_CODES).toEqual({
      UNAUTHORIZED: 4001,
      NOT_FOUND: 4004,
      ROOM_FULL: 4009,
      ROOM_CLOSED: 4010,
      RATE_LIMITED: 4029,
    });
  });

  it("uses a 32-char unambiguous ROOM_CODE_ALPHABET excluding 0, O, 1, I", () => {
    expect(ROOM_CODE_ALPHABET).toHaveLength(32);
    expect(new Set(ROOM_CODE_ALPHABET).size).toBe(32);
    for (const forbidden of ["0", "O", "1", "I"]) {
      expect(ROOM_CODE_ALPHABET).not.toContain(forbidden);
    }
  });

  it("generates valid 6-char room codes matching the unambiguous alphabet", () => {
    for (let i = 0; i < 50; i += 1) {
      const code = generateRoomCode();
      expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
      expect(RoomCodeSchema.safeParse(code).success).toBe(true);
    }

    // Deterministic unbiased mapping check (32-char power-of-2 alphabet)
    const zeroBytes = generateRoomCode((n) => new Uint8Array(n).fill(0));
    const wrapBytes = generateRoomCode((n) => new Uint8Array(n).fill(32));
    const maxBytes = generateRoomCode((n) => new Uint8Array(n).fill(255));
    expect(zeroBytes).toBe("AAAAAA");
    expect(wrapBytes).toBe("AAAAAA");
    expect(maxBytes).toBe("999999");
  });

  it("normalizes and validates room codes", () => {
    expect(normalizeRoomCode(" ab2c3d ")).toBe("AB2C3D");
    expect(RoomCodeSchema.parse(" ab2c3d ")).toBe("AB2C3D");

    expect(RoomCodeSchema.safeParse("0O1IAB").success).toBe(false);
    expect(RoomCodeSchema.safeParse("ABC").success).toBe(false);
    expect(RoomCodeSchema.safeParse("ABCDEFG").success).toBe(false);
    expect(RoomCodeSchema.safeParse("AB2C3!").success).toBe(false);
  });
});

describe("Multiplayer REST and room snapshot schemas", () => {
  it("validates create room, quick match, and public room directory payloads", () => {
    expect(CreateRoomRequestSchema.parse({ difficulty: "hard" })).toEqual({
      difficulty: "hard",
    });
    expect(CreateRoomRequestSchema.parse({})).toEqual({ difficulty: "easy" });

    const created = {
      roomCode: "AB2C3D",
      inviteUrl: "/room/AB2C3D",
      visibility: "private" as const,
      difficulty: "medium" as const,
    };
    expect(CreateRoomResponseSchema.parse(created)).toEqual(created);

    expect(QuickMatchRequestSchema.parse({ difficulty: "easy" })).toEqual({
      difficulty: "easy",
    });

    const quickMatch = {
      roomCode: "XY7Z89",
      inviteUrl: "/room/XY7Z89",
      visibility: "public" as const,
      difficulty: "easy" as const,
      created: true,
    };
    expect(QuickMatchResponseSchema.parse(quickMatch)).toEqual(quickMatch);

    const summary = PublicRoomSummarySchema.parse({
      roomCode: "XY7Z89",
      difficulty: "easy",
      playerCount: 3,
      maxPlayers: 4,
      status: "waiting",
      createdAt: 1733400000000,
    });
    expect(
      PublicRoomsResponseSchema.parse({ rooms: [summary] }),
    ).toEqual({ rooms: [summary] });

    expect(
      PublicRoomSummarySchema.safeParse({
        ...summary,
        playerCount: 5,
      }).success,
    ).toBe(false);
  });

  it("validates RoomSnapshotSchema enforcing max 4 players", () => {
    const player = {
      playerId: "user_1",
      displayName: "SpeedyFox",
      isGuest: false,
      role: "racer" as const,
      status: "connected" as const,
      isHost: true,
      completedWords: 0,
      charIndex: 0,
      wpmTenths: 0,
      accuracyBps: 10000,
      placement: null,
      durationMs: null,
    };

    const snapshot = {
      roomCode: "AB2C3D",
      visibility: "private" as const,
      status: "waiting" as const,
      difficulty: "easy" as const,
      maxPlayers: 4,
      matchId: null,
      promptSeed: null,
      totalWords: 0,
      pacerBotEnabled: false,
      pacerBotSpeed: 80 as const,
      isRanked: false,
      countdownEndsAt: null,
      raceStartedAt: null,
      podiumEndsAt: null,
      players: [player],
    };

    expect(RoomSnapshotSchema.parse(snapshot)).toEqual(snapshot);

    expect(
      RoomSnapshotSchema.safeParse({
        ...snapshot,
        players: Array.from({ length: 5 }, (_, i) => ({
          ...player,
          playerId: `user_${i}`,
        })),
      }).success,
    ).toBe(false);
  });
});

describe("Multiplayer WebSocket message schemas", () => {
  it("accepts valid ClientWsMessage variants (hello token/guest, progress, finish, start_pacer_match)", () => {
    expect(
      ClientWsMessageSchema.parse({
        type: "hello",
        token: "header.payload.sig",
      }),
    ).toEqual({
      type: "hello",
      token: "header.payload.sig",
    });

    expect(
      ClientWsMessageSchema.parse({
        type: "hello",
        guestId: "550e8400-e29b-41d4-a716-446655440000",
        displayName: "GuestFox",
      }),
    ).toEqual({
      type: "hello",
      guestId: "550e8400-e29b-41d4-a716-446655440000",
      displayName: "GuestFox",
    });

    const parsedProgress = ClientWsMessageSchema.parse({
      type: "progress",
      completedWords: 12,
      charIndex: 64,
      wpmTenths: 845,
      grossWpmTenths: 900,
      accuracyBps: 9750,
    });
    expect(parsedProgress).toEqual({
      type: "progress",
      completedWords: 12,
      charIndex: 64,
      accuracyBps: 9750,
    });
    expect("wpmTenths" in parsedProgress).toBe(false);
    expect("grossWpmTenths" in parsedProgress).toBe(false);

    expect(
      ClientWsMessageSchema.parse({
        type: "finish",
        correctChars: 145,
        totalTypedChars: 150,
        correctKeystrokes: 148,
        totalKeystrokes: 153,
        completedWords: 30,
        telemetrySummary: {
          meanIkiMs: 118.5,
          stdDevIkiMs: 15.1,
          pasteBlockedCount: 0,
        },
      }),
    ).toMatchObject({ type: "finish", correctChars: 145 });

    expect(
      ClientWsMessageSchema.parse({
        type: "start_pacer_match",
        targetWpm: 80,
      }),
    ).toEqual({ type: "start_pacer_match", targetWpm: 80 });

    expect(
      ClientWsMessageSchema.parse({
        type: "configure_pacer_bot",
        enabled: true,
        targetWpm: 110,
      }),
    ).toEqual({ type: "configure_pacer_bot", enabled: true, targetWpm: 110 });

    expect(
      ClientWsMessageSchema.parse({
        type: "set_difficulty",
        difficulty: "hard",
      }),
    ).toEqual({ type: "set_difficulty", difficulty: "hard" });

    expect(ClientWsMessageSchema.parse({ type: "start_match" })).toEqual({
      type: "start_match",
    });
    expect(ClientWsMessageSchema.parse({ type: "rematch" })).toEqual({
      type: "rematch",
    });
    expect(ClientWsMessageSchema.parse({ type: "ping" })).toEqual({
      type: "ping",
    });
  });

  it("rejects invalid ClientWsMessage payloads (unknown type, negative completedWords, invalid hello)", () => {
    expect(
      ClientWsMessageSchema.safeParse({ type: "cheat_win" }).success,
    ).toBe(false);

    expect(
      ClientWsMessageSchema.safeParse({
        type: "progress",
        completedWords: -1,
        charIndex: 0,
        accuracyBps: 10000,
      }).success,
    ).toBe(false);

    expect(
      ClientWsMessageSchema.safeParse({
        type: "start_pacer_match",
        targetWpm: 999,
      }).success,
    ).toBe(false);

    expect(
      ClientWsMessageSchema.safeParse({
        type: "hello",
      }).success,
    ).toBe(false);
  });

  it("validates ServerWsMessage variants", () => {
    expect(
      ServerWsMessageSchema.parse({
        type: "player_progress",
        playerId: "guest:1",
        completedWords: 12,
        charIndex: 64,
        wpmTenths: 845,
        accuracyBps: 9750,
      }),
    ).toMatchObject({ type: "player_progress", wpmTenths: 845 });

    expect(
      ServerWsMessageSchema.parse({
        type: "countdown",
        secondsRemaining: 3,
        endsAt: 1733400003000,
      }),
    ).toMatchObject({ type: "countdown", secondsRemaining: 3 });

    expect(
      ServerWsMessageSchema.parse({
        type: "race_started",
        matchId: "match_123",
        difficulty: "medium",
        promptSeed: 42,
        startedAt: 1733400003000,
      }),
    ).toMatchObject({ type: "race_started", promptSeed: 42 });

    expect(
      ServerWsMessageSchema.parse({
        type: "error",
        code: "ROOM_FULL",
        message: "This room is full (4/4)",
      }),
    ).toMatchObject({ type: "error", code: "ROOM_FULL" });

    expect(
      ServerWsMessageSchema.parse({
        type: "room_closed",
        reason: "Not enough players remained",
      }),
    ).toMatchObject({ type: "room_closed" });

    expect(
      ServerWsMessageSchema.parse({
        type: "pong",
        serverTimeMs: 1733400005000,
      }),
    ).toMatchObject({ type: "pong" });
  });
});

describe("Internal settlement schemas", () => {
  it("validates InternalSettlementRequestSchema and enforces max 4 results", () => {
    const resultItem = {
      userId: "user_1",
      wpmTenths: 950,
      grossWpmTenths: 980,
      accuracyBps: 9820,
      durationMs: 24500,
      wordsTyped: 30,
      placement: 1,
      telemetrySummary: {
        meanIkiMs: 112,
        stdDevIkiMs: 14,
        pasteBlockedCount: 0,
      },
    };

    const validReq = {
      matchId: "match_abc",
      roomType: "public" as const,
      difficulty: "easy" as const,
      humanPlayerCount: 2,
      pacerBotEnabled: false,
      results: [resultItem],
    };

    expect(InternalSettlementRequestSchema.parse(validReq)).toEqual(validReq);

    expect(
      InternalSettlementRequestSchema.safeParse({
        ...validReq,
        roomType: "solo",
      }).success,
    ).toBe(false);

    expect(
      InternalSettlementRequestSchema.safeParse({
        ...validReq,
        results: Array.from({ length: 5 }, (_, i) => ({
          ...resultItem,
          userId: `user_${i}`,
          placement: i + 1,
        })),
      }).success,
    ).toBe(false);

    expect(
      InternalSettlementResponseSchema.parse({
        matchId: "match_abc",
        settledCount: 1,
        results: [
          {
            userId: "user_1",
            settled: true,
            alreadySettled: false,
            isNewPersonalBest: true,
            isRanked: true,
            flagged: false,
            skippedReason: null,
          },
        ],
      }),
    ).toMatchObject({ settledCount: 1 });
  });
});
