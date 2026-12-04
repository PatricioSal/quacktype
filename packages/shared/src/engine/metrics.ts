import type { TelemetrySummary, WordTiming } from "../schemas/telemetry";

export const MIN_RANKED_ACCURACY_BPS = 8500;
export const MAX_PLAUSIBLE_WPM_TENTHS = 2600;

export type MetricsInput = {
  correctChars: number;
  totalTypedChars: number;
  correctKeystrokes: number;
  totalKeystrokes: number;
  elapsedMs: number;
};

export type ComputedMetrics = {
  wpmTenths: number;
  grossWpmTenths: number;
  accuracyBps: number;
  isLeaderboardEligible: boolean;
  isPlausible: boolean;
};

function computeWpmTenths(chars: number, elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) {
    return 0;
  }
  if (!Number.isFinite(chars) || chars <= 0) {
    return 0;
  }

  // Clamp tiny positive sub-millisecond durations to 1ms so division never overflows to Infinity.
  const effectiveElapsedMs = Math.max(1, elapsedMs);
  const rawTenths = ((chars / 5) / (effectiveElapsedMs / 60_000)) * 10;
  if (!Number.isFinite(rawTenths)) {
    return 0;
  }
  return Math.max(0, Math.round(rawTenths));
}

export function calculateMetrics(input: MetricsInput): ComputedMetrics {
  const wpmTenths = computeWpmTenths(input.correctChars, input.elapsedMs);
  const grossWpmTenths = computeWpmTenths(
    input.totalTypedChars,
    input.elapsedMs,
  );

  let accuracyBps: number;
  if (!Number.isFinite(input.totalKeystrokes) || input.totalKeystrokes <= 0) {
    accuracyBps = 10_000;
  } else {
    const safeCorrect = Number.isFinite(input.correctKeystrokes)
      ? Math.max(0, input.correctKeystrokes)
      : 0;
    const rawBps = Math.round(
      (safeCorrect / Math.max(1, input.totalKeystrokes)) * 10_000,
    );
    accuracyBps = Math.min(10_000, Math.max(0, rawBps));
  }

  const isPlausible = wpmTenths <= MAX_PLAUSIBLE_WPM_TENTHS;
  const isLeaderboardEligible =
    accuracyBps >= MIN_RANKED_ACCURACY_BPS && isPlausible;

  return {
    wpmTenths,
    grossWpmTenths,
    accuracyBps,
    isLeaderboardEligible,
    isPlausible,
  };
}

export function computeTelemetrySummary(
  keystrokeTimestampsMs: readonly number[],
  pasteBlockedCount: number,
): TelemetrySummary {
  const safePasteBlockedCount = Number.isFinite(pasteBlockedCount)
    ? Math.max(0, Math.floor(pasteBlockedCount))
    : 0;

  if (keystrokeTimestampsMs.length < 2) {
    return {
      meanIkiMs: 0,
      stdDevIkiMs: 0,
      pasteBlockedCount: safePasteBlockedCount,
    };
  }

  const intervals: number[] = [];
  let sum = 0;
  for (let i = 1; i < keystrokeTimestampsMs.length; i += 1) {
    const prev = keystrokeTimestampsMs[i - 1]!;
    const curr = keystrokeTimestampsMs[i]!;
    const delta = Math.max(0, curr - prev);
    intervals.push(delta);
    sum += delta;
  }

  const meanIkiMs = sum / intervals.length;
  let squaredDiffSum = 0;
  for (const interval of intervals) {
    const diff = interval - meanIkiMs;
    squaredDiffSum += diff * diff;
  }
  const stdDevIkiMs = Math.sqrt(squaredDiffSum / intervals.length);

  return {
    meanIkiMs,
    stdDevIkiMs,
    pasteBlockedCount: safePasteBlockedCount,
  };
}

export function extractHardestWords(
  wordTimings: readonly WordTiming[],
  limit = 3,
): WordTiming[] {
  if (limit <= 0 || wordTimings.length === 0) {
    return [];
  }

  return [...wordTimings]
    .sort((a, b) => {
      if (b.errors !== a.errors) {
        return b.errors - a.errors;
      }
      if (b.durationMs !== a.durationMs) {
        return b.durationMs - a.durationMs;
      }
      return a.wordIndex - b.wordIndex;
    })
    .slice(0, limit);
}
