import { describe, expect, it } from "vitest";
import {
  MAX_PLAUSIBLE_WPM_TENTHS,
  MIN_RANKED_ACCURACY_BPS,
  TelemetrySummarySchema,
  WordTimingSchema,
  calculateMetrics,
  computeTelemetrySummary,
  extractHardestWords,
  type WordTiming,
} from "../../index";

describe("metrics constants", () => {
  it("exports expected ranked accuracy floor and plausible WPM ceiling", () => {
    expect(MIN_RANKED_ACCURACY_BPS).toBe(8500);
    expect(MAX_PLAUSIBLE_WPM_TENTHS).toBe(2600);
  });
});

describe("calculateMetrics", () => {
  it("computes exact Net WPM, Gross WPM, and accuracy in integer units", () => {
    const fiftyWpm = calculateMetrics({
      correctChars: 250,
      totalTypedChars: 250,
      correctKeystrokes: 250,
      totalKeystrokes: 250,
      elapsedMs: 60_000,
    });
    expect(fiftyWpm).toEqual({
      wpmTenths: 500,
      grossWpmTenths: 500,
      accuracyBps: 10_000,
      isLeaderboardEligible: true,
      isPlausible: true,
    });

    const oneTwentyWpm = calculateMetrics({
      correctChars: 300,
      totalTypedChars: 325,
      correctKeystrokes: 300,
      totalKeystrokes: 325,
      elapsedMs: 30_000,
    });
    expect(oneTwentyWpm.wpmTenths).toBe(1200);
    expect(oneTwentyWpm.grossWpmTenths).toBe(1300);
    expect(oneTwentyWpm.accuracyBps).toBe(9231);
    expect(oneTwentyWpm.isLeaderboardEligible).toBe(true);
    expect(oneTwentyWpm.isPlausible).toBe(true);
  });

  it("never returns NaN or Infinity when elapsedMs is zero, negative, or sub-millisecond", () => {
    const zeroElapsed = calculateMetrics({
      correctChars: 50,
      totalTypedChars: 50,
      correctKeystrokes: 50,
      totalKeystrokes: 50,
      elapsedMs: 0,
    });
    expect(zeroElapsed.wpmTenths).toBe(0);
    expect(zeroElapsed.grossWpmTenths).toBe(0);
    expect(Number.isFinite(zeroElapsed.wpmTenths)).toBe(true);
    expect(Number.isFinite(zeroElapsed.grossWpmTenths)).toBe(true);

    const negativeElapsed = calculateMetrics({
      correctChars: 50,
      totalTypedChars: 60,
      correctKeystrokes: 50,
      totalKeystrokes: 60,
      elapsedMs: -250,
    });
    expect(negativeElapsed.wpmTenths).toBe(0);
    expect(negativeElapsed.grossWpmTenths).toBe(0);

    for (const tinyElapsedMs of [0.5, 0.0001, Number.MIN_VALUE]) {
      const tiny = calculateMetrics({
        correctChars: 5,
        totalTypedChars: 5,
        correctKeystrokes: 5,
        totalKeystrokes: 5,
        elapsedMs: tinyElapsedMs,
      });
      expect(Number.isFinite(tiny.wpmTenths)).toBe(true);
      expect(Number.isNaN(tiny.wpmTenths)).toBe(false);
      expect(Number.isFinite(tiny.grossWpmTenths)).toBe(true);
      expect(Number.isNaN(tiny.grossWpmTenths)).toBe(false);
      expect(tiny.wpmTenths).toBeGreaterThanOrEqual(0);
    }
  });

  it("returns accuracyBps 10000 when totalKeystrokes is 0", () => {
    const empty = calculateMetrics({
      correctChars: 0,
      totalTypedChars: 0,
      correctKeystrokes: 0,
      totalKeystrokes: 0,
      elapsedMs: 0,
    });
    expect(empty.accuracyBps).toBe(10_000);
    expect(empty.wpmTenths).toBe(0);
    expect(empty.grossWpmTenths).toBe(0);
  });

  it("enforces accuracy floor (8500 bps) and plausibility ceiling (2600 tenths) boundaries", () => {
    const exactFloor = calculateMetrics({
      correctChars: 250,
      totalTypedChars: 294,
      correctKeystrokes: 8500,
      totalKeystrokes: 10_000,
      elapsedMs: 60_000,
    });
    expect(exactFloor.accuracyBps).toBe(8500);
    expect(exactFloor.isLeaderboardEligible).toBe(true);

    const belowFloor = calculateMetrics({
      correctChars: 250,
      totalTypedChars: 294,
      correctKeystrokes: 8499,
      totalKeystrokes: 10_000,
      elapsedMs: 60_000,
    });
    expect(belowFloor.accuracyBps).toBe(8499);
    expect(belowFloor.isLeaderboardEligible).toBe(false);

    // 1300 correct chars in 60,000ms => 260.0 WPM => 2600 tenths
    const exactCeiling = calculateMetrics({
      correctChars: 1300,
      totalTypedChars: 1300,
      correctKeystrokes: 1300,
      totalKeystrokes: 1300,
      elapsedMs: 60_000,
    });
    expect(exactCeiling.wpmTenths).toBe(2600);
    expect(exactCeiling.isPlausible).toBe(true);
    expect(exactCeiling.isLeaderboardEligible).toBe(true);

    // 1300.5 chars equiv -> 2601 tenths (1301 chars in 60,000ms = 260.2 => 2602; use 2601 exact)
    // ((correctChars / 5) / (elapsedMs / 60_000)) * 10 = (correctChars * 120_000) / elapsedMs
    // With correctChars = 2601, elapsedMs = 120_000 => wpmTenths = 2601
    const aboveCeiling = calculateMetrics({
      correctChars: 2601,
      totalTypedChars: 2601,
      correctKeystrokes: 2601,
      totalKeystrokes: 2601,
      elapsedMs: 120_000,
    });
    expect(aboveCeiling.wpmTenths).toBe(2601);
    expect(aboveCeiling.isPlausible).toBe(false);
    expect(aboveCeiling.isLeaderboardEligible).toBe(false);
  });
});

describe("computeTelemetrySummary", () => {
  it("returns 0 mean and stdDev when fewer than 2 keystrokes exist", () => {
    expect(computeTelemetrySummary([], 0)).toEqual({
      meanIkiMs: 0,
      stdDevIkiMs: 0,
      pasteBlockedCount: 0,
    });

    expect(computeTelemetrySummary([500], 2)).toEqual({
      meanIkiMs: 0,
      stdDevIkiMs: 0,
      pasteBlockedCount: 2,
    });
  });

  it("computes accurate meanIkiMs and stdDevIkiMs for steady and variable cadences", () => {
    const steady = computeTelemetrySummary([1000, 1100, 1200, 1300], 0);
    expect(steady).toEqual({
      meanIkiMs: 100,
      stdDevIkiMs: 0,
      pasteBlockedCount: 0,
    });
    expect(TelemetrySummarySchema.safeParse(steady).success).toBe(true);

    // IKIs: [100, 200] -> mean = 150, variance = 2500, stdDev = 50
    const variable = computeTelemetrySummary([1000, 1100, 1300], 3);
    expect(variable.meanIkiMs).toBe(150);
    expect(variable.stdDevIkiMs).toBe(50);
    expect(variable.pasteBlockedCount).toBe(3);
    expect(TelemetrySummarySchema.safeParse(variable).success).toBe(true);
  });
});

describe("extractHardestWords", () => {
  it("ranks words with errors first and slowest duration next, capped at limit = 3", () => {
    const timings: WordTiming[] = [
      { wordIndex: 0, word: "fast", durationMs: 250, errors: 0 },
      { wordIndex: 1, word: "slowest", durationMs: 1400, errors: 0 },
      { wordIndex: 2, word: "tricky", durationMs: 600, errors: 2 },
      { wordIndex: 3, word: "typo", durationMs: 900, errors: 1 },
      { wordIndex: 4, word: "medium", durationMs: 800, errors: 0 },
    ];
    const snapshot = [...timings];

    const hardest = extractHardestWords(timings);
    expect(hardest).toHaveLength(3);
    expect(hardest.map((w) => w.word)).toEqual(["tricky", "typo", "slowest"]);
    expect(timings).toEqual(snapshot);

    for (const wordTiming of hardest) {
      expect(WordTimingSchema.safeParse(wordTiming).success).toBe(true);
    }

    const topTwo = extractHardestWords(timings, 2);
    expect(topTwo.map((w) => w.word)).toEqual(["tricky", "typo"]);
  });
});
