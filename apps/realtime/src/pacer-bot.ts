import {
  calculateMetrics,
  mulberry32,
  type PacerBotSpeed,
} from "@typing-game/shared";

export interface PacerBotProgressInput {
  seed: number;
  targetWpm: PacerBotSpeed;
  words: readonly string[];
  elapsedMs: number;
}

export interface PacerBotProgressResult {
  completedWords: number;
  charIndex: number;
  finished: boolean;
  currentWpmTenths: number;
}

const MIN_JITTER_FACTOR = 0.85;
const JITTER_SPAN = 0.3;

/**
 * Deterministically computes Pacer Bot progress with seeded per-word cadence jitter.
 */
export function computePacerBotProgress(
  input: PacerBotProgressInput,
): PacerBotProgressResult {
  const { seed, targetWpm, words, elapsedMs } = input;
  if (words.length === 0) {
    return {
      completedWords: 0,
      charIndex: 0,
      finished: true,
      currentWpmTenths: 0,
    };
  }

  let totalChars = 0;
  for (let i = 0; i < words.length; i += 1) {
    totalChars += words[i]!.length + (i < words.length - 1 ? 1 : 0);
  }

  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) {
    return {
      completedWords: 0,
      charIndex: 0,
      finished: false,
      currentWpmTenths: 0,
    };
  }

  const rng = mulberry32(seed);
  const msPerChar = 60_000 / (targetWpm * 5);

  let completedWords = 0;
  let accumulatedMs = 0;
  let accumulatedChars = 0;
  let charIndex = 0;

  for (let i = 0; i < words.length; i += 1) {
    const wordChars = words[i]!.length + (i < words.length - 1 ? 1 : 0);
    const jitter = MIN_JITTER_FACTOR + rng() * JITTER_SPAN;
    const wordDurationMs = Math.max(1, wordChars * msPerChar * jitter);

    if (elapsedMs >= accumulatedMs + wordDurationMs) {
      completedWords += 1;
      accumulatedMs += wordDurationMs;
      accumulatedChars += wordChars;
    } else {
      const fraction = Math.max(
        0,
        Math.min(1, (elapsedMs - accumulatedMs) / wordDurationMs),
      );
      const charsInWord = Math.floor(fraction * wordChars);
      charIndex = Math.min(totalChars, accumulatedChars + charsInWord);
      break;
    }
  }

  const finished = completedWords === words.length;
  if (finished) {
    charIndex = totalChars;
  }

  const effectiveElapsedMs = finished
    ? Math.max(1, accumulatedMs)
    : Math.max(1, elapsedMs);
  const metrics = calculateMetrics({
    correctChars: charIndex,
    totalTypedChars: charIndex,
    correctKeystrokes: charIndex,
    totalKeystrokes: charIndex,
    elapsedMs: effectiveElapsedMs,
  });

  return {
    completedWords,
    charIndex,
    finished,
    currentWpmTenths: metrics.wpmTenths,
  };
}
