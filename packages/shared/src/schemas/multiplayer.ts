import { z } from "zod";
import {
  DisplayNameSchema,
  DuckCosmeticsSchema,
  PlanSchema,
  PlayerBadgeSchema,
  UserRoleSchema,
} from "./settings";
import { DifficultySchema, TelemetrySummarySchema } from "./telemetry";

export const MAX_PLAYERS = 4;

export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 6;

export const WS_RATE_LIMIT_PER_SEC = 10;

export const PACER_BOT_SPEEDS = [50, 80, 110] as const;

export const WS_CLOSE_CODES = {
  UNAUTHORIZED: 4001,
  NOT_FOUND: 4004,
  ROOM_FULL: 4009,
  ROOM_CLOSED: 4010,
  RATE_LIMITED: 4029,
} as const;

const ROOM_CODE_REGEX = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

/**
 * Normalizes user-entered room codes by trimming whitespace and uppercasing.
 */
export function normalizeRoomCode(input: string): string {
  return input.trim().toUpperCase();
}

/**
 * Generates an unambiguous 6-character room code.
 * ROOM_CODE_ALPHABET has length 32 (power of 2), so masking bytes with 31 has zero modulo bias.
 */
export function generateRoomCode(
  randomBytes?: (n: number) => Uint8Array,
): string {
  const bytes = randomBytes
    ? randomBytes(ROOM_CODE_LENGTH)
    : globalThis.crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH));

  if (bytes.length < ROOM_CODE_LENGTH) {
    throw new Error(
      `Expected at least ${ROOM_CODE_LENGTH} random bytes, received ${bytes.length}`,
    );
  }

  let code = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    const index = bytes[i]! & 31;
    code += ROOM_CODE_ALPHABET[index]!;
  }
  return code;
}

export const RoomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(ROOM_CODE_REGEX, "Room code must be 6 valid alphanumeric characters");
export type RoomCode = z.infer<typeof RoomCodeSchema>;

export const RoomVisibilitySchema = z.enum(["public", "private"]);
export type RoomVisibility = z.infer<typeof RoomVisibilitySchema>;

export const RoomStatusSchema = z.enum([
  "waiting",
  "countdown",
  "racing",
  "finished",
  "closed",
]);
export type RoomStatus = z.infer<typeof RoomStatusSchema>;

export const PacerBotSpeedSchema = z.union([
  z.literal(50),
  z.literal(80),
  z.literal(110),
]);
export type PacerBotSpeed = z.infer<typeof PacerBotSpeedSchema>;

export const PlayerRoleInRoomSchema = z.enum(["racer", "spectator", "bot"]);
export type PlayerRoleInRoom = z.infer<typeof PlayerRoleInRoomSchema>;

export const PlayerConnectionStatusSchema = z.enum([
  "connected",
  "reconnecting",
  "dnf",
  "finished",
]);
export type PlayerConnectionStatus = z.infer<
  typeof PlayerConnectionStatusSchema
>;

export const RealtimeJwtPayloadSchema = z.object({
  sub: z.string().min(1),
  name: z.string().min(1),
  isGuest: z.literal(false),
  plan: PlanSchema,
  role: UserRoleSchema,
  cyberDuckUnlocked: z.boolean().optional(),
  badge: PlayerBadgeSchema.nullable().optional(),
  iat: z.number().int().nonnegative(),
  exp: z.number().int().nonnegative(),
});
export type RealtimeJwtPayload = z.infer<typeof RealtimeJwtPayloadSchema>;

export const RealtimeTokenResponseSchema = z.object({
  token: z.string().min(1),
  expiresAt: z.number().int().nonnegative(),
});
export type RealtimeTokenResponse = z.infer<typeof RealtimeTokenResponseSchema>;

export const RoomPlayerStateSchema = z.object({
  playerId: z.string().min(1),
  displayName: z.string().min(1),
  isGuest: z.boolean(),
  role: PlayerRoleInRoomSchema,
  status: PlayerConnectionStatusSchema,
  isHost: z.boolean(),
  completedWords: z.number().int().nonnegative(),
  charIndex: z.number().int().nonnegative(),
  wpmTenths: z.number().int().nonnegative(),
  grossWpmTenths: z.number().int().nonnegative().optional(),
  accuracyBps: z.number().int().min(0).max(10_000),
  placement: z.number().int().min(1).max(MAX_PLAYERS).nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  finishedAt: z.number().int().nonnegative().nullable().optional(),
  duck: DuckCosmeticsSchema.optional(),
  badge: PlayerBadgeSchema.nullable().optional(),
});
export type RoomPlayerState = z.infer<typeof RoomPlayerStateSchema>;

export const RoomSnapshotSchema = z.object({
  roomCode: RoomCodeSchema,
  visibility: RoomVisibilitySchema,
  status: RoomStatusSchema,
  difficulty: DifficultySchema,
  maxPlayers: z.number().int().min(1).max(MAX_PLAYERS),
  matchId: z.string().min(1).nullable(),
  promptSeed: z.number().int().nonnegative().nullable(),
  totalWords: z.number().int().nonnegative(),
  pacerBotEnabled: z.boolean(),
  pacerBotSpeed: PacerBotSpeedSchema,
  isRanked: z.boolean(),
  countdownEndsAt: z.number().int().nonnegative().nullable(),
  raceStartedAt: z.number().int().nonnegative().nullable(),
  podiumEndsAt: z.number().int().nonnegative().nullable(),
  players: z.array(RoomPlayerStateSchema).max(MAX_PLAYERS),
  selfPlayerId: z.string().min(1).optional(),
});
export type RoomSnapshot = z.infer<typeof RoomSnapshotSchema>;

export const PublicRoomSummarySchema = z.object({
  roomCode: RoomCodeSchema,
  difficulty: DifficultySchema,
  playerCount: z.number().int().min(0).max(MAX_PLAYERS),
  maxPlayers: z.number().int().min(1).max(MAX_PLAYERS),
  status: RoomStatusSchema,
  createdAt: z.number().int().nonnegative(),
});
export type PublicRoomSummary = z.infer<typeof PublicRoomSummarySchema>;

export const CreateRoomRequestSchema = z.object({
  difficulty: DifficultySchema.default("easy"),
});
export type CreateRoomRequest = z.infer<typeof CreateRoomRequestSchema>;

export const CreateRoomResponseSchema = z.object({
  roomCode: RoomCodeSchema,
  inviteUrl: z.string().min(1),
  visibility: z.literal("private"),
  difficulty: DifficultySchema,
});
export type CreateRoomResponse = z.infer<typeof CreateRoomResponseSchema>;

export const QuickMatchRequestSchema = z.object({
  difficulty: DifficultySchema.default("easy"),
});
export type QuickMatchRequest = z.infer<typeof QuickMatchRequestSchema>;

export const QuickMatchResponseSchema = z.object({
  roomCode: RoomCodeSchema,
  inviteUrl: z.string().min(1),
  visibility: z.literal("public"),
  difficulty: DifficultySchema,
  created: z.boolean().optional(),
});
export type QuickMatchResponse = z.infer<typeof QuickMatchResponseSchema>;

export const PublicRoomsResponseSchema = z.object({
  rooms: z.array(PublicRoomSummarySchema),
});
export type PublicRoomsResponse = z.infer<typeof PublicRoomsResponseSchema>;

export const WsErrorCodeSchema = z.enum([
  "UNAUTHORIZED",
  "ROOM_NOT_FOUND",
  "ROOM_FULL",
  "ROOM_CLOSED",
  "RATE_LIMITED",
  "INVALID_MESSAGE",
  "FORBIDDEN",
  "INVALID_STATE",
]);
export type WsErrorCode = z.infer<typeof WsErrorCodeSchema>;

export const ClientWsHelloMessageSchema = z
  .object({
    type: z.literal("hello"),
    token: z.string().min(1).optional(),
    guestId: z.string().min(1).max(128).optional(),
    displayName: DisplayNameSchema.optional(),
    duck: DuckCosmeticsSchema.optional(),
  })
  .refine(
    (msg) =>
      Boolean(msg.token) || (Boolean(msg.guestId) && Boolean(msg.displayName)),
    {
      message: "hello message requires either token or guestId + displayName",
    },
  );

export const ClientWsMessageSchema = z.discriminatedUnion("type", [
  ClientWsHelloMessageSchema,
  z.object({
    type: z.literal("set_difficulty"),
    difficulty: DifficultySchema,
  }),
  z.object({
    type: z.literal("configure_pacer_bot"),
    enabled: z.boolean(),
    targetWpm: PacerBotSpeedSchema.optional(),
  }),
  z.object({
    type: z.literal("start_match"),
  }),
  z.object({
    type: z.literal("start_pacer_match"),
    targetWpm: PacerBotSpeedSchema.default(80),
  }),
  z.object({
    type: z.literal("progress"),
    completedWords: z.number().int().nonnegative(),
    charIndex: z.number().int().nonnegative(),
    accuracyBps: z.number().int().min(0).max(10_000),
  }),
  z.object({
    type: z.literal("finish"),
    correctChars: z.number().int().nonnegative().max(50_000),
    totalTypedChars: z.number().int().nonnegative().max(50_000),
    correctKeystrokes: z.number().int().nonnegative().max(50_000),
    totalKeystrokes: z.number().int().nonnegative().max(50_000),
    completedWords: z.number().int().nonnegative().optional(),
    telemetrySummary: TelemetrySummarySchema.optional(),
  }),
  z.object({
    type: z.literal("rematch"),
  }),
  z.object({
    type: z.literal("ping"),
    clientTimeMs: z.number().int().nonnegative().optional(),
  }),
]);
export type ClientWsMessage = z.infer<typeof ClientWsMessageSchema>;

export const ServerWsMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("room_snapshot"),
    room: RoomSnapshotSchema,
  }),
  z.object({
    type: z.literal("player_progress"),
    playerId: z.string().min(1),
    completedWords: z.number().int().nonnegative(),
    charIndex: z.number().int().nonnegative(),
    wpmTenths: z.number().int().nonnegative(),
    accuracyBps: z.number().int().min(0).max(10_000),
  }),
  z.object({
    type: z.literal("countdown"),
    secondsRemaining: z.number().int().min(0).max(60),
    endsAt: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("race_started"),
    matchId: z.string().min(1),
    difficulty: DifficultySchema,
    promptSeed: z.number().int().nonnegative(),
    startedAt: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("player_finished"),
    playerId: z.string().min(1),
    placement: z.number().int().min(1).max(MAX_PLAYERS).nullable(),
    status: PlayerConnectionStatusSchema,
    wpmTenths: z.number().int().nonnegative(),
    grossWpmTenths: z.number().int().nonnegative(),
    accuracyBps: z.number().int().min(0).max(10_000),
    durationMs: z.number().int().nonnegative().nullable(),
  }),
  z.object({
    type: z.literal("race_finished"),
    matchId: z.string().min(1),
    isRanked: z.boolean(),
    podiumEndsAt: z.number().int().nonnegative().nullable(),
    results: z.array(RoomPlayerStateSchema).max(MAX_PLAYERS),
  }),
  z.object({
    type: z.literal("room_closed"),
    reason: z.string().min(1),
  }),
  z.object({
    type: z.literal("error"),
    code: WsErrorCodeSchema,
    message: z.string().min(1),
  }),
  z.object({
    type: z.literal("pong"),
    serverTimeMs: z.number().int().nonnegative(),
    clientTimeMs: z.number().int().nonnegative().optional(),
  }),
]);
export type ServerWsMessage = z.infer<typeof ServerWsMessageSchema>;

export const InternalSettlementPlayerSchema = z.object({
  userId: z.string().min(1),
  wpmTenths: z.number().int().nonnegative(),
  grossWpmTenths: z.number().int().nonnegative(),
  accuracyBps: z.number().int().min(0).max(10_000),
  durationMs: z.number().int().nonnegative(),
  wordsTyped: z.number().int().nonnegative(),
  placement: z.number().int().min(1).max(MAX_PLAYERS).nullable(),
  telemetrySummary: TelemetrySummarySchema.nullable().optional(),
});
export type InternalSettlementPlayer = z.infer<
  typeof InternalSettlementPlayerSchema
>;

export const InternalSettlementRequestSchema = z.object({
  matchId: z.string().min(1),
  roomType: z.enum(["public", "private"]),
  difficulty: DifficultySchema,
  humanPlayerCount: z.number().int().min(1).max(MAX_PLAYERS),
  pacerBotEnabled: z.boolean(),
  results: z.array(InternalSettlementPlayerSchema).min(1).max(MAX_PLAYERS),
});
export type InternalSettlementRequest = z.infer<
  typeof InternalSettlementRequestSchema
>;

export const InternalSettlementResultItemSchema = z.object({
  userId: z.string().min(1),
  settled: z.boolean(),
  alreadySettled: z.boolean(),
  isNewPersonalBest: z.boolean(),
  isRanked: z.boolean(),
  flagged: z.boolean(),
  skippedReason: z.enum(["USER_NOT_FOUND"]).nullable().optional(),
});
export type InternalSettlementResultItem = z.infer<
  typeof InternalSettlementResultItemSchema
>;

export const InternalSettlementResponseSchema = z.object({
  matchId: z.string().min(1),
  settledCount: z.number().int().nonnegative(),
  results: z.array(InternalSettlementResultItemSchema).max(MAX_PLAYERS),
});
export type InternalSettlementResponse = z.infer<
  typeof InternalSettlementResponseSchema
>;
