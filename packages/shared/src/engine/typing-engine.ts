import type {
  Difficulty,
  TelemetrySummary,
  TypingMode,
  WordTiming,
  WpmBucket,
} from "../schemas/telemetry";
import {
  calculateMetrics,
  computeTelemetrySummary,
  extractHardestWords,
  type ComputedMetrics,
} from "./metrics";

export type TypingStatus = "idle" | "running" | "finished";

export type KeystrokeEvent = {
  key: string;
  timestampMs: number;
};

export type CorrectCharDelta = {
  timestampMs: number;
  delta: 1 | -1;
};

export type TypingState = {
  promptText: string;
  words: string[];
  mode: TypingMode;
  status: TypingStatus;
  currentWordIndex: number;
  currentInput: string;
  completedInputs: string[];
  startedAtMs: number | null;
  finishedAtMs: number | null;
  totalKeystrokes: number;
  correctKeystrokes: number;
  correctedErrors: number;
  uncorrectedErrors: number;
  pasteBlockedCount: number;
  keystrokeTimestampsMs: number[];
  errorTimestampsMs: number[];
  wordTimings: WordTiming[];
  correctChars: number;
  totalTypedChars: number;
  currentWordStartedAtMs: number | null;
  currentWordErrors: number;
  correctCharDeltas: CorrectCharDelta[];
};

export type CompletedSprint = {
  difficulty: Difficulty;
  promptSeed: number;
  metrics: ComputedMetrics;
  elapsedMs: number;
  buckets: WpmBucket[];
  hardestWords: WordTiming[];
  telemetry: TelemetrySummary;
  correctedErrors: number;
  uncorrectedErrors: number;
};

const CONTROL_CHAR_RE = /[\x00-\x1F\x7F]/;

export function isPrintableCharacterKey(key: string): boolean {
  return key.length === 1 && key !== " " && !CONTROL_CHAR_RE.test(key);
}

export type LiveSprintStatsInput = {
  state: TypingState;
  completedSprint: CompletedSprint | null;
  tickNowMs: number | null;
  raceStartMsOverride?: number | null;
  wordStartOffsets?: readonly number[];
};

export type LiveSprintStats = {
  wpm: number;
  wpmTenths: number;
  accuracyPercent: number;
  accuracyBps: number;
  progressPercent: number;
  elapsedSec: number;
  charIndex: number;
};

/** Computes character start indices for each word in a space-delimited prompt. */
export function buildWordStartOffsets(words: readonly string[]): number[] {
  const offsets: number[] = [];
  let cursor = 0;
  for (let i = 0; i < words.length; i += 1) {
    offsets.push(cursor);
    cursor += (words[i]?.length ?? 0) + 1;
  }
  return offsets;
}

/** Computes the clamped prompt character index for the active typing position. */
export function computeTypingCharIndex(
  state: TypingState,
  wordStartOffsets?: readonly number[],
): number {
  if (state.status === "finished") {
    return state.promptText.length;
  }
  let currentWordStart = 0;
  if (wordStartOffsets) {
    currentWordStart = wordStartOffsets[state.currentWordIndex] ?? 0;
  } else {
    for (let i = 0; i < state.currentWordIndex; i += 1) {
      currentWordStart += (state.words[i]?.length ?? 0) + 1;
    }
  }
  const currentWordLen = state.words[state.currentWordIndex]?.length ?? 0;
  return Math.min(
    state.promptText.length,
    currentWordStart + Math.min(state.currentInput.length, currentWordLen),
  );
}

/**
 * Computes live HUD/race-track telemetry for both singleplayer and multiplayer sprints.
 */
export function computeLiveSprintStats({
  state,
  completedSprint,
  tickNowMs,
  raceStartMsOverride,
  wordStartOffsets,
}: LiveSprintStatsInput): LiveSprintStats {
  if (state.status === "finished" && completedSprint) {
    return {
      wpm: completedSprint.metrics.wpmTenths / 10,
      wpmTenths: completedSprint.metrics.wpmTenths,
      accuracyPercent: completedSprint.metrics.accuracyBps / 100,
      accuracyBps: completedSprint.metrics.accuracyBps,
      progressPercent: 100,
      elapsedSec: Math.floor(completedSprint.elapsedMs / 1000),
      charIndex: state.promptText.length,
    };
  }

  const startedAtMs = raceStartMsOverride ?? state.startedAtMs;
  if (
    startedAtMs === null ||
    (raceStartMsOverride == null && state.status === "idle")
  ) {
    return {
      wpm: 0,
      wpmTenths: 0,
      accuracyPercent: 100,
      accuracyBps: 10_000,
      progressPercent: 0,
      elapsedSec: 0,
      charIndex: 0,
    };
  }

  const lastKeystrokeMs =
    state.keystrokeTimestampsMs[state.keystrokeTimestampsMs.length - 1] ??
    startedAtMs;
  const effectiveNowMs = Math.max(tickNowMs ?? startedAtMs, lastKeystrokeMs);
  const elapsedMs = Math.max(0, effectiveNowMs - startedAtMs);
  const elapsedSec = Math.floor(elapsedMs / 1000);

  const computed = calculateMetrics({
    correctChars: state.correctChars,
    totalTypedChars: state.totalTypedChars,
    correctKeystrokes: state.correctKeystrokes,
    totalKeystrokes: state.totalKeystrokes,
    elapsedMs,
  });

  const activeTargetLength = Math.max(
    1,
    (state.words[state.currentWordIndex] ?? "").length,
  );
  const partialWordProgress = Math.min(
    1,
    state.currentInput.length / activeTargetLength,
  );
  const progressPercent =
    state.words.length === 0
      ? 0
      : Math.min(
          99,
          Math.round(
            ((state.currentWordIndex + partialWordProgress) /
              state.words.length) *
              100,
          ),
        );

  const charIndex = computeTypingCharIndex(state, wordStartOffsets);
  const visibleWpmTenths = elapsedMs < 250 ? 0 : computed.wpmTenths;

  return {
    wpm: visibleWpmTenths / 10,
    wpmTenths: visibleWpmTenths,
    accuracyPercent: computed.accuracyBps / 100,
    accuracyBps: computed.accuracyBps,
    progressPercent,
    elapsedSec,
    charIndex,
  };
}

type CharCounts = {
  correctChars: number;
  totalTypedChars: number;
  uncorrectedErrors: number;
};

function computeCharCounts(
  words: readonly string[],
  completedInputs: readonly string[],
  currentWordIndex: number,
  currentInput: string,
): CharCounts {
  let correctChars = 0;
  let totalTypedChars = 0;
  let uncorrectedErrors = 0;

  for (let i = 0; i < completedInputs.length; i += 1) {
    const target = words[i];
    const typed = completedInputs[i];
    if (target === undefined || typed === undefined) {
      continue;
    }

    const minLen = Math.min(typed.length, target.length);
    for (let j = 0; j < minLen; j += 1) {
      if (typed[j] === target[j]) {
        correctChars += 1;
      } else {
        uncorrectedErrors += 1;
      }
    }
    uncorrectedErrors += Math.abs(target.length - typed.length);
    totalTypedChars += typed.length;

    // Count the separating space after every non-final completed word.
    // Credit correctChars only when the word had no skipped characters (matches Space accounting).
    if (i < words.length - 1) {
      totalTypedChars += 1;
      if (typed.length >= target.length) {
        correctChars += 1;
      }
    }
  }

  if (currentWordIndex < words.length) {
    const target = words[currentWordIndex];
    if (target !== undefined) {
      const minLen = Math.min(currentInput.length, target.length);
      for (let j = 0; j < minLen; j += 1) {
        if (currentInput[j] === target[j]) {
          correctChars += 1;
        } else {
          uncorrectedErrors += 1;
        }
      }
      if (currentInput.length > target.length) {
        uncorrectedErrors += currentInput.length - target.length;
      }
      totalTypedChars += currentInput.length;
    }
  }

  return { correctChars, totalTypedChars, uncorrectedErrors };
}

export function createTypingState(
  promptText: string,
  mode: TypingMode,
): TypingState {
  const words = promptText.length > 0 ? promptText.split(" ") : [];

  return {
    promptText,
    words,
    mode,
    status: "idle",
    currentWordIndex: 0,
    currentInput: "",
    completedInputs: [],
    startedAtMs: null,
    finishedAtMs: null,
    totalKeystrokes: 0,
    correctKeystrokes: 0,
    correctedErrors: 0,
    uncorrectedErrors: 0,
    pasteBlockedCount: 0,
    keystrokeTimestampsMs: [],
    errorTimestampsMs: [],
    wordTimings: [],
    correctChars: 0,
    totalTypedChars: 0,
    currentWordStartedAtMs: null,
    currentWordErrors: 0,
    correctCharDeltas: [],
  };
}

export function applyKeystroke(
  state: TypingState,
  event: KeystrokeEvent,
): TypingState {
  if (state.status === "finished" || state.words.length === 0) {
    return state;
  }

  const targetWord = state.words[state.currentWordIndex];
  if (targetWord === undefined) {
    return state;
  }

  const { key, timestampMs } = event;
  const isLastWord = state.currentWordIndex === state.words.length - 1;

  if (key === "Backspace") {
    if (state.status !== "running" || state.currentInput.length === 0) {
      return state;
    }

    const deletedIndex = state.currentInput.length - 1;
    const deletedChar = state.currentInput[deletedIndex];
    const wasError =
      deletedIndex >= targetWord.length ||
      targetWord[deletedIndex] !== deletedChar;
    const nextInput = state.currentInput.slice(0, -1);

    const nextCorrectCharDeltas = wasError
      ? state.correctCharDeltas
      : [...state.correctCharDeltas, { timestampMs, delta: -1 as const }];

    const counts = computeCharCounts(
      state.words,
      state.completedInputs,
      state.currentWordIndex,
      nextInput,
    );

    return {
      ...state,
      currentInput: nextInput,
      correctedErrors: state.correctedErrors + (wasError ? 1 : 0),
      correctCharDeltas: nextCorrectCharDeltas,
      ...counts,
    };
  }

  if (key === " ") {
    // Ignore Space while idle or before typing into the current word.
    if (state.status === "idle" || state.currentInput.length === 0) {
      return state;
    }

    // Strict Word Lock blocks Space whenever the word is incomplete or has any typo.
    if (state.mode === "strict_word_lock" && state.currentInput !== targetWord) {
      return state;
    }

    const skippedChars = Math.max(
      0,
      targetWord.length - state.currentInput.length,
    );
    const isSpaceCorrect = !isLastWord && skippedChars === 0;
    const wordStartedAt = state.currentWordStartedAtMs ?? timestampMs;
    const wordTiming: WordTiming = {
      wordIndex: state.currentWordIndex,
      word: targetWord,
      durationMs: Math.max(0, timestampMs - wordStartedAt),
      errors: state.currentWordErrors + skippedChars,
    };

    const nextCompletedInputs = [...state.completedInputs, state.currentInput];
    const nextWordIndex = state.currentWordIndex + 1;
    const nextWordTimings = [...state.wordTimings, wordTiming];
    const nextKeystrokeTimestamps = [
      ...state.keystrokeTimestampsMs,
      timestampMs,
    ];
    const nextCorrectCharDeltas = isSpaceCorrect
      ? [...state.correctCharDeltas, { timestampMs, delta: 1 as const }]
      : state.correctCharDeltas;
    const nextErrorTimestamps = isSpaceCorrect
      ? state.errorTimestampsMs
      : [...state.errorTimestampsMs, timestampMs];

    const counts = computeCharCounts(
      state.words,
      nextCompletedInputs,
      nextWordIndex,
      "",
    );

    return {
      ...state,
      status: isLastWord ? "finished" : "running",
      currentWordIndex: nextWordIndex,
      currentInput: "",
      completedInputs: nextCompletedInputs,
      finishedAtMs: isLastWord ? timestampMs : null,
      totalKeystrokes: state.totalKeystrokes + 1,
      correctKeystrokes: state.correctKeystrokes + (isSpaceCorrect ? 1 : 0),
      keystrokeTimestampsMs: nextKeystrokeTimestamps,
      errorTimestampsMs: nextErrorTimestamps,
      correctCharDeltas: nextCorrectCharDeltas,
      wordTimings: nextWordTimings,
      currentWordStartedAtMs: isLastWord ? null : timestampMs,
      currentWordErrors: 0,
      ...counts,
    };
  }

  if (!isPrintableCharacterKey(key)) {
    return state;
  }

  const startedAtMs = state.startedAtMs ?? timestampMs;
  const wordStartedAtMs = state.currentWordStartedAtMs ?? timestampMs;
  const charIndex = state.currentInput.length;
  const isCorrect =
    charIndex < targetWord.length && targetWord[charIndex] === key;
  const nextInput = state.currentInput + key;

  const nextTotalKeystrokes = state.totalKeystrokes + 1;
  const nextCorrectKeystrokes = state.correctKeystrokes + (isCorrect ? 1 : 0);
  const nextKeystrokeTimestamps = [...state.keystrokeTimestampsMs, timestampMs];
  const nextCorrectCharDeltas = isCorrect
    ? [...state.correctCharDeltas, { timestampMs, delta: 1 as const }]
    : state.correctCharDeltas;
  const nextErrorTimestamps = isCorrect
    ? state.errorTimestampsMs
    : [...state.errorTimestampsMs, timestampMs];
  const nextWordErrors = state.currentWordErrors + (isCorrect ? 0 : 1);

  const shouldFinishOnLastWord =
    isLastWord &&
    (state.mode === "free_flow"
      ? nextInput.length >= targetWord.length
      : nextInput === targetWord);

  if (shouldFinishOnLastWord) {
    const wordTiming: WordTiming = {
      wordIndex: state.currentWordIndex,
      word: targetWord,
      durationMs: Math.max(0, timestampMs - wordStartedAtMs),
      errors: nextWordErrors,
    };
    const nextCompletedInputs = [...state.completedInputs, nextInput];
    const nextWordIndex = state.currentWordIndex + 1;
    const counts = computeCharCounts(
      state.words,
      nextCompletedInputs,
      nextWordIndex,
      "",
    );

    return {
      ...state,
      status: "finished",
      startedAtMs,
      finishedAtMs: timestampMs,
      currentWordIndex: nextWordIndex,
      currentInput: "",
      completedInputs: nextCompletedInputs,
      totalKeystrokes: nextTotalKeystrokes,
      correctKeystrokes: nextCorrectKeystrokes,
      keystrokeTimestampsMs: nextKeystrokeTimestamps,
      errorTimestampsMs: nextErrorTimestamps,
      correctCharDeltas: nextCorrectCharDeltas,
      wordTimings: [...state.wordTimings, wordTiming],
      currentWordStartedAtMs: null,
      currentWordErrors: 0,
      ...counts,
    };
  }

  const counts = computeCharCounts(
    state.words,
    state.completedInputs,
    state.currentWordIndex,
    nextInput,
  );

  return {
    ...state,
    status: "running",
    startedAtMs,
    currentInput: nextInput,
    totalKeystrokes: nextTotalKeystrokes,
    correctKeystrokes: nextCorrectKeystrokes,
    keystrokeTimestampsMs: nextKeystrokeTimestamps,
    errorTimestampsMs: nextErrorTimestamps,
    correctCharDeltas: nextCorrectCharDeltas,
    currentWordStartedAtMs: wordStartedAtMs,
    currentWordErrors: nextWordErrors,
    ...counts,
  };
}

export function recordPasteBlocked(state: TypingState): TypingState {
  return {
    ...state,
    pasteBlockedCount: state.pasteBlockedCount + 1,
  };
}

export function buildWpmBuckets(
  state: TypingState,
  nowMs: number,
): WpmBucket[] {
  if (state.startedAtMs === null) {
    return [];
  }

  const startedAtMs = state.startedAtMs;
  const endMs = state.finishedAtMs ?? nowMs;
  const elapsedMs = Math.max(0, endMs - startedAtMs);
  const totalSeconds = Math.max(1, Math.ceil(elapsedMs / 1000));

  const correctPerBucket = new Array<number>(totalSeconds).fill(0);
  const errorsPerBucket = new Array<number>(totalSeconds).fill(0);

  for (const entry of state.correctCharDeltas) {
    const offset = Math.max(0, entry.timestampMs - startedAtMs);
    const bucketIdx = Math.min(totalSeconds - 1, Math.floor(offset / 1000));
    correctPerBucket[bucketIdx] =
      (correctPerBucket[bucketIdx] ?? 0) + entry.delta;
  }

  for (const ts of state.errorTimestampsMs) {
    const offset = Math.max(0, ts - startedAtMs);
    const bucketIdx = Math.min(totalSeconds - 1, Math.floor(offset / 1000));
    errorsPerBucket[bucketIdx] = (errorsPerBucket[bucketIdx] ?? 0) + 1;
  }

  const buckets: WpmBucket[] = [];
  let cumulativeCorrect = 0;

  for (let i = 0; i < totalSeconds; i += 1) {
    const second = i + 1;
    cumulativeCorrect = Math.max(
      0,
      cumulativeCorrect + (correctPerBucket[i] ?? 0),
    );
    const bucketElapsedMs = Math.min(elapsedMs, second * 1000);
    const { wpmTenths } = calculateMetrics({
      correctChars: cumulativeCorrect,
      totalTypedChars: cumulativeCorrect,
      correctKeystrokes: cumulativeCorrect,
      totalKeystrokes: cumulativeCorrect,
      elapsedMs: bucketElapsedMs,
    });

    buckets.push({
      second,
      wpmTenths,
      errors: errorsPerBucket[i] ?? 0,
    });
  }

  return buckets;
}

export function buildCompletedSprint(
  state: TypingState,
  difficulty: Difficulty,
  promptSeed: number,
): CompletedSprint {
  const lastKeystrokeMs =
    state.keystrokeTimestampsMs[state.keystrokeTimestampsMs.length - 1];
  const endMs =
    state.finishedAtMs ?? lastKeystrokeMs ?? state.startedAtMs ?? 0;
  const elapsedMs =
    state.startedAtMs === null ? 0 : Math.max(0, endMs - state.startedAtMs);

  const metrics = calculateMetrics({
    correctChars: state.correctChars,
    totalTypedChars: state.totalTypedChars,
    correctKeystrokes: state.correctKeystrokes,
    totalKeystrokes: state.totalKeystrokes,
    elapsedMs,
  });

  const buckets = buildWpmBuckets(state, endMs);
  const hardestWords = extractHardestWords(state.wordTimings);
  const telemetry = computeTelemetrySummary(
    state.keystrokeTimestampsMs,
    state.pasteBlockedCount,
  );

  return {
    difficulty,
    promptSeed,
    metrics,
    elapsedMs,
    buckets,
    hardestWords,
    telemetry,
    correctedErrors: state.correctedErrors,
    uncorrectedErrors: state.uncorrectedErrors,
  };
}
