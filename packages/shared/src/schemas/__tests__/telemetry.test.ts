import { describe, expect, it } from "vitest";
import {
  DifficultySchema,
  MatchResultSchema,
  TelemetrySummarySchema,
  TypingModeSchema,
  WordTimingSchema,
  WpmBucketSchema,
} from "../telemetry";

describe("Telemetry schemas", () => {
  it("validates DifficultySchema and TypingModeSchema", () => {
    expect(DifficultySchema.parse("easy")).toBe("easy");
    expect(DifficultySchema.parse("medium")).toBe("medium");
    expect(DifficultySchema.parse("hard")).toBe("hard");
    expect(DifficultySchema.safeParse("extreme").success).toBe(false);

    expect(TypingModeSchema.parse("free_flow")).toBe("free_flow");
    expect(TypingModeSchema.parse("strict_word_lock")).toBe("strict_word_lock");
    expect(TypingModeSchema.safeParse("sudden_death").success).toBe(false);
  });

  it("validates TelemetrySummarySchema", () => {
    const valid = {
      meanIkiMs: 112.5,
      stdDevIkiMs: 24.1,
      pasteBlockedCount: 0,
    };
    expect(TelemetrySummarySchema.parse(valid)).toEqual(valid);

    expect(
      TelemetrySummarySchema.safeParse({
        meanIkiMs: -1,
        stdDevIkiMs: 10,
        pasteBlockedCount: 0,
      }).success,
    ).toBe(false);

    expect(
      TelemetrySummarySchema.safeParse({
        meanIkiMs: 100,
        stdDevIkiMs: 10,
        pasteBlockedCount: 1.5,
      }).success,
    ).toBe(false);
  });

  it("validates WordTimingSchema and WpmBucketSchema", () => {
    const timing = {
      wordIndex: 0,
      word: "hello",
      durationMs: 420,
      errors: 1,
    };
    expect(WordTimingSchema.parse(timing)).toEqual(timing);
    expect(
      WordTimingSchema.safeParse({ ...timing, wordIndex: -1 }).success,
    ).toBe(false);

    const bucket = {
      second: 5,
      wpmTenths: 985,
    };
    expect(WpmBucketSchema.parse(bucket)).toEqual(bucket);
    expect(
      WpmBucketSchema.safeParse({ second: 5, wpmTenths: -10 }).success,
    ).toBe(false);
  });

  it("validates MatchResultSchema bounds and rejects negative WPM or accuracyBps > 10000", () => {
    const validResult = {
      wpmTenths: 1043,
      grossWpmTenths: 1080,
      accuracyBps: 9845,
      durationMs: 28400,
      difficulty: "medium",
      mode: "free_flow",
    };

    expect(MatchResultSchema.parse(validResult)).toEqual(validResult);

    expect(
      MatchResultSchema.safeParse({
        ...validResult,
        wpmTenths: 0,
        grossWpmTenths: 0,
        accuracyBps: 0,
        durationMs: 0,
      }).success,
    ).toBe(true);

    expect(
      MatchResultSchema.safeParse({
        ...validResult,
        accuracyBps: 10000,
      }).success,
    ).toBe(true);

    expect(
      MatchResultSchema.safeParse({
        ...validResult,
        wpmTenths: -1,
      }).success,
    ).toBe(false);

    expect(
      MatchResultSchema.safeParse({
        ...validResult,
        accuracyBps: 10001,
      }).success,
    ).toBe(false);

    expect(
      MatchResultSchema.safeParse({
        ...validResult,
        accuracyBps: -1,
      }).success,
    ).toBe(false);

    expect(
      MatchResultSchema.safeParse({
        ...validResult,
        wpmTenths: 104.3,
      }).success,
    ).toBe(false);
  });
});
