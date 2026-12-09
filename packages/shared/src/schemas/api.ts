import { z } from "zod";
import {
  DisplayNameSchema,
  DuckCosmeticsSchema,
  LayoutConfigSchema,
  MAX_TIP_CENTS,
  MIN_TIP_CENTS,
  PlanSchema,
  PlayerBadgeSchema,
  UserRoleSchema,
  VisualSettingsSchema,
} from "./settings";
import { DifficultySchema, TelemetrySummarySchema } from "./telemetry";

export const RoomTypeSchema = z.enum(["solo", "public", "private"]);
export type RoomType = z.infer<typeof RoomTypeSchema>;

export const MatchModeSchema = z.enum(["single", "multiplayer"]);
export type MatchMode = z.infer<typeof MatchModeSchema>;

export const SinglePlayerStartRequestSchema = z.object({
  difficulty: DifficultySchema,
});
export type SinglePlayerStartRequest = z.infer<
  typeof SinglePlayerStartRequestSchema
>;

export const SinglePlayerTokenPayloadSchema = z.object({
  sessionId: z.uuid(),
  userId: z.string().min(1),
  difficulty: DifficultySchema,
  promptSeed: z.number().int().nonnegative(),
  issuedAt: z.number().int().nonnegative(),
});
export type SinglePlayerTokenPayload = z.infer<
  typeof SinglePlayerTokenPayloadSchema
>;

export const SinglePlayerStartResponseSchema = z.object({
  token: z.string().min(1),
  sessionId: z.uuid(),
  difficulty: DifficultySchema,
  promptSeed: z.number().int().nonnegative(),
  issuedAt: z.number().int().nonnegative(),
});
export type SinglePlayerStartResponse = z.infer<
  typeof SinglePlayerStartResponseSchema
>;

export const SinglePlayerBeginRequestSchema = z.object({
  token: z.string().min(1),
});
export type SinglePlayerBeginRequest = z.infer<
  typeof SinglePlayerBeginRequestSchema
>;

export const SinglePlayerBeginTokenPayloadSchema = z.object({
  sessionId: z.uuid(),
  userId: z.string().min(1),
  beganAt: z.number().int().nonnegative(),
});
export type SinglePlayerBeginTokenPayload = z.infer<
  typeof SinglePlayerBeginTokenPayloadSchema
>;

export const SinglePlayerBeginResponseSchema = z.object({
  beginToken: z.string().min(1),
});
export type SinglePlayerBeginResponse = z.infer<
  typeof SinglePlayerBeginResponseSchema
>;

export const SinglePlayerFinishRequestSchema = z.object({
  token: z.string().min(1),
  beginToken: z.string().min(1),
  correctChars: z.number().int().nonnegative().max(50_000),
  totalTypedChars: z.number().int().nonnegative().max(50_000),
  correctKeystrokes: z.number().int().nonnegative().max(50_000),
  totalKeystrokes: z.number().int().nonnegative().max(50_000),
  clientDurationMs: z.number().int().nonnegative(),
  telemetrySummary: TelemetrySummarySchema.optional(),
});
export type SinglePlayerFinishRequest = z.infer<
  typeof SinglePlayerFinishRequestSchema
>;

export const SinglePlayerFinishResponseSchema = z.object({
  settled: z.boolean(),
  alreadySettled: z.boolean(),
  matchId: z.string().min(1),
  isNewPersonalBest: z.boolean(),
  isRanked: z.boolean(),
  flagged: z.boolean(),
  flagReason: z.string().nullable(),
  wpmTenths: z.number().int().nonnegative(),
  grossWpmTenths: z.number().int().nonnegative(),
  accuracyBps: z.number().int().min(0).max(10_000),
});
export type SinglePlayerFinishResponse = z.infer<
  typeof SinglePlayerFinishResponseSchema
>;

export const LeaderboardQuerySchema = z.object({
  difficulty: DifficultySchema.default("easy"),
  mode: MatchModeSchema.default("single"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type LeaderboardQuery = z.infer<typeof LeaderboardQuerySchema>;

export const LeaderboardEntryDtoSchema = z.object({
  rank: z.number().int().min(1),
  userId: z.string().min(1),
  displayName: z.string().min(1),
  image: z.string().nullable(),
  bestWpmTenths: z.number().int().nonnegative(),
  accuracyBps: z.number().int().min(0).max(10_000),
  achievedAt: z.string(),
  duck: DuckCosmeticsSchema.nullable().optional(),
  badge: PlayerBadgeSchema.nullable().optional(),
});
export type LeaderboardEntryDto = z.infer<typeof LeaderboardEntryDtoSchema>;

export const LeaderboardResponseSchema = z.object({
  difficulty: DifficultySchema,
  mode: MatchModeSchema,
  entries: z.array(LeaderboardEntryDtoSchema),
  totalPlayers: z.number().int().nonnegative(),
  currentUserRank: z.number().int().min(1).nullable(),
  currentUserEntry: LeaderboardEntryDtoSchema.nullable(),
});
export type LeaderboardResponse = z.infer<typeof LeaderboardResponseSchema>;

export const PreferencesUpdateRequestSchema = z.object({
  visualSettings: VisualSettingsSchema.optional(),
  activeLayout: LayoutConfigSchema.optional(),
  displayName: DisplayNameSchema.optional(),
});
export type PreferencesUpdateRequest = z.infer<
  typeof PreferencesUpdateRequestSchema
>;

export const PreferencesResponseSchema = z.object({
  visualSettings: VisualSettingsSchema,
  activeLayout: LayoutConfigSchema,
  displayName: z.string().min(1),
  plan: PlanSchema,
  role: UserRoleSchema,
  cyberDuckUnlocked: z.boolean().optional(),
  isDonor: z.boolean().optional(),
  totalDonatedCents: z.number().int().nonnegative().optional(),
});
export type PreferencesResponse = z.infer<typeof PreferencesResponseSchema>;

export const RecentMatchDtoSchema = z.object({
  id: z.string().min(1),
  mode: MatchModeSchema,
  roomType: RoomTypeSchema,
  difficulty: DifficultySchema,
  isRanked: z.boolean(),
  wpmTenths: z.number().int().nonnegative(),
  grossWpmTenths: z.number().int().nonnegative(),
  accuracyBps: z.number().int().min(0).max(10_000),
  durationMs: z.number().int().nonnegative(),
  placement: z.number().int().min(1).nullable(),
  playerCount: z.number().int().min(1),
  flagged: z.boolean(),
  createdAt: z.string(),
});
export type RecentMatchDto = z.infer<typeof RecentMatchDtoSchema>;

export const PersonalBestDtoSchema = z.object({
  difficulty: DifficultySchema,
  mode: MatchModeSchema,
  bestWpmTenths: z.number().int().nonnegative(),
  accuracyBps: z.number().int().min(0).max(10_000),
  achievedAt: z.string(),
  duck: DuckCosmeticsSchema.nullable().optional(),
  badge: PlayerBadgeSchema.nullable().optional(),
});
export type PersonalBestDto = z.infer<typeof PersonalBestDtoSchema>;

export const UserStatsDtoSchema = z.object({
  gamesPlayed: z.number().int().nonnegative(),
  multiplayerWins: z.number().int().nonnegative(),
  totalWordsTyped: z.number().int().nonnegative(),
  avgWpmTenths: z.number().int().nonnegative(),
});
export type UserStatsDto = z.infer<typeof UserStatsDtoSchema>;

export const ProfileResponseSchema = z.object({
  user: z.object({
    id: z.string().min(1),
    email: z.email(),
    displayName: z.string().min(1),
    image: z.string().nullable(),
    plan: PlanSchema,
    role: UserRoleSchema,
    isDonor: z.boolean().optional(),
    totalDonatedCents: z.number().int().nonnegative().optional(),
    donatedAt: z.string().nullable().optional(),
    badge: PlayerBadgeSchema.nullable().optional(),
  }),
  stats: UserStatsDtoSchema,
  personalBests: z.array(PersonalBestDtoSchema),
  recentMatches: z.array(RecentMatchDtoSchema),
});
export type ProfileResponse = z.infer<typeof ProfileResponseSchema>;

export const BillingCheckoutRequestSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("supporter_pack") }),
  z.object({
    kind: z.literal("tip"),
    amountCents: z.number().int().min(MIN_TIP_CENTS).max(MAX_TIP_CENTS),
  }),
]);
export type BillingCheckoutRequest = z.infer<
  typeof BillingCheckoutRequestSchema
>;

export const BillingCheckoutResponseSchema = z.object({
  checkoutUrl: z.string().url(),
});
export type BillingCheckoutResponse = z.infer<
  typeof BillingCheckoutResponseSchema
>;

export const BillingConfirmRequestSchema = z.object({
  sessionId: z.string().trim().min(4).max(200),
});
export type BillingConfirmRequest = z.infer<typeof BillingConfirmRequestSchema>;

export const BillingConfirmResponseSchema = z.object({
  status: z.enum(["completed", "pending"]),
  plan: PlanSchema,
  isDonor: z.boolean(),
  totalDonatedCents: z.number().int().nonnegative(),
});
export type BillingConfirmResponse = z.infer<
  typeof BillingConfirmResponseSchema
>;
