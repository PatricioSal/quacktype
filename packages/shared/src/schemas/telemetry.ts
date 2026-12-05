import { z } from "zod";

export const DifficultySchema = z.enum(["easy", "medium", "hard"]);
export type Difficulty = z.infer<typeof DifficultySchema>;

export const TypingModeSchema = z.enum(["free_flow", "strict_word_lock"]);
export type TypingMode = z.infer<typeof TypingModeSchema>;

export const TelemetrySummarySchema = z.object({
  meanIkiMs: z.number().nonnegative(),
  stdDevIkiMs: z.number().nonnegative(),
  pasteBlockedCount: z.number().int().nonnegative(),
});
export type TelemetrySummary = z.infer<typeof TelemetrySummarySchema>;

export const WordTimingSchema = z.object({
  wordIndex: z.number().int().nonnegative(),
  word: z.string().min(1),
  durationMs: z.number().nonnegative(),
  errors: z.number().int().nonnegative(),
});
export type WordTiming = z.infer<typeof WordTimingSchema>;

export const WpmBucketSchema = z.object({
  second: z.number().int().nonnegative(),
  wpmTenths: z.number().int().nonnegative(),
  errors: z.number().int().nonnegative().optional(),
});
export type WpmBucket = z.infer<typeof WpmBucketSchema>;

export const MatchResultSchema = z.object({
  wpmTenths: z.number().int().nonnegative(),
  grossWpmTenths: z.number().int().nonnegative(),
  accuracyBps: z.number().int().min(0).max(10_000),
  durationMs: z.number().int().nonnegative(),
  difficulty: DifficultySchema,
  mode: TypingModeSchema,
  telemetrySummary: TelemetrySummarySchema.optional(),
  wpmBuckets: z.array(WpmBucketSchema).optional(),
  wordTimings: z.array(WordTimingSchema).optional(),
});
export type MatchResult = z.infer<typeof MatchResultSchema>;
