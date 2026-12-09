import { describe, expect, it } from "vitest";
import {
  TelemetrySummarySchema,
  WordTimingSchema,
  WpmBucketSchema,
  applyKeystroke,
  buildCompletedSprint,
  buildWordStartOffsets,
  buildWpmBuckets,
  computeLiveSprintStats,
  computeTypingCharIndex,
  createTypingState,
  isPrintableCharacterKey,
  recordPasteBlocked,
  type TypingState,
} from "../../index";

function typeSequence(
  initial: TypingState,
  keys: readonly string[],
  startMs = 1000,
  stepMs = 100,
): TypingState {
  let state = initial;
  for (let i = 0; i < keys.length; i += 1) {
    state = applyKeystroke(state, {
      key: keys[i]!,
      timestampMs: startMs + i * stepMs,
    });
  }
  return state;
}

describe("Typing engine initialization & key filtering", () => {
  it("starts idle, ignores Space while idle, and transitions to running on first printable char", () => {
    const initial = createTypingState("hello world", "free_flow");
    expect(initial.status).toBe("idle");
    expect(initial.startedAtMs).toBeNull();
    expect(initial.finishedAtMs).toBeNull();
    expect(initial.words).toEqual(["hello", "world"]);
    expect(initial.currentWordIndex).toBe(0);
    expect(initial.currentInput).toBe("");
    expect(initial.completedInputs).toEqual([]);
    expect(initial.pasteBlockedCount).toBe(0);

    const afterIdleSpace = applyKeystroke(initial, {
      key: " ",
      timestampMs: 500,
    });
    expect(afterIdleSpace).toEqual(initial);
    expect(afterIdleSpace.status).toBe("idle");
    expect(afterIdleSpace.startedAtMs).toBeNull();

    const afterFirstChar = applyKeystroke(initial, {
      key: "h",
      timestampMs: 1000,
    });
    expect(afterFirstChar.status).toBe("running");
    expect(afterFirstChar.startedAtMs).toBe(1000);
    expect(afterFirstChar.currentInput).toBe("h");
    expect(afterFirstChar.totalKeystrokes).toBe(1);
    expect(afterFirstChar.correctKeystrokes).toBe(1);
  });

  it("ignores non-character modifier and navigation keys without mutating counters", () => {
    const ignoredKeys = [
      "Shift",
      "Control",
      "Alt",
      "Meta",
      "CapsLock",
      "Escape",
      "ArrowLeft",
      "ArrowRight",
      "ArrowUp",
      "ArrowDown",
      "Tab",
      "Enter",
    ];

    const idle = createTypingState("hello world", "free_flow");
    for (const key of ignoredKeys) {
      const next = applyKeystroke(idle, { key, timestampMs: 1000 });
      expect(next).toEqual(idle);
      expect(next.totalKeystrokes).toBe(0);
      expect(next.errorTimestampsMs).toHaveLength(0);
    }

    const running = applyKeystroke(idle, { key: "h", timestampMs: 1000 });
    for (const key of ignoredKeys) {
      const next = applyKeystroke(running, { key, timestampMs: 1100 });
      expect(next).toEqual(running);
      expect(next.totalKeystrokes).toBe(1);
      expect(next.correctKeystrokes).toBe(1);
      expect(next.errorTimestampsMs).toHaveLength(0);
      expect(next.uncorrectedErrors).toBe(0);
    }
  });

  it("increments pasteBlockedCount via recordPasteBlocked without changing other fields", () => {
    const initial = createTypingState("hello world", "free_flow");
    const once = recordPasteBlocked(initial);
    const twice = recordPasteBlocked(once);

    expect(initial.pasteBlockedCount).toBe(0);
    expect(once.pasteBlockedCount).toBe(1);
    expect(twice.pasteBlockedCount).toBe(2);
    expect(twice.status).toBe("idle");
    expect(twice.totalKeystrokes).toBe(0);
  });
});

describe("free_flow mode", () => {
  it("allows advancing past typos on Space, keeps Backspace within current word, and finishes on final char", () => {
    let state = createTypingState("cat dog", "free_flow");

    // Type "cxt" (1 typo) and press Space -> advances to "dog" with 1 uncorrected error
    state = typeSequence(state, ["c", "x", "t", " "], 1000, 100);
    expect(state.status).toBe("running");
    expect(state.currentWordIndex).toBe(1);
    expect(state.currentInput).toBe("");
    expect(state.completedInputs).toEqual(["cxt"]);
    expect(state.uncorrectedErrors).toBe(1);
    expect(state.errorTimestampsMs).toEqual([1100]);

    // Backspace on empty current word MUST NOT cross back into "cxt"
    const afterBlockedBackspace = applyKeystroke(state, {
      key: "Backspace",
      timestampMs: 1450,
    });
    expect(afterBlockedBackspace.currentWordIndex).toBe(1);
    expect(afterBlockedBackspace.completedInputs).toEqual(["cxt"]);
    expect(afterBlockedBackspace.currentInput).toBe("");

    // Type "dz", Backspace to fix 'z' (correctedErrors = 1), then type "og" -> finishes on final char 'g'
    state = typeSequence(state, ["d", "z", "Backspace", "o", "g"], 1500, 100);
    expect(state.status).toBe("finished");
    expect(state.finishedAtMs).toBe(1900);
    expect(state.completedInputs).toEqual(["cxt", "dog"]);
    expect(state.correctedErrors).toBe(1);
    expect(state.uncorrectedErrors).toBe(1);
    // Prompt "cat dog" (7 chars): 'c','t',' ','d','o','g' = 6 correct chars
    expect(state.correctChars).toBe(6);

    // Further keystrokes after finished are ignored
    const afterFinished = applyKeystroke(state, {
      key: "a",
      timestampMs: 2500,
    });
    expect(afterFinished).toEqual(state);
  });

  it("finishes when pressing Space after typing into the final word and counts skipped chars as errors", () => {
    let state = createTypingState("cat dog", "free_flow");
    state = typeSequence(state, ["c", "a", "t", " ", "d", " "], 1000, 100);

    expect(state.status).toBe("finished");
    expect(state.finishedAtMs).toBe(1500);
    expect(state.completedInputs).toEqual(["cat", "d"]);
    // Skipped 'o' and 'g' -> 2 uncorrected errors
    expect(state.uncorrectedErrors).toBe(2);
    // 'c','a','t',' ','d' -> 5 correct chars
    expect(state.correctChars).toBe(5);
    // Early Space on incomplete final word records error rather than inflating accuracy to 100%
    expect(state.totalKeystrokes).toBe(6);
    expect(state.correctKeystrokes).toBe(5);
  });

  it("handles zero-elapsed single-character sprint without NaN or Infinity", () => {
    let state = createTypingState("a", "free_flow");
    state = applyKeystroke(state, { key: "a", timestampMs: 1000 });

    expect(state.status).toBe("finished");
    expect(state.correctChars).toBe(1);

    const completed = buildCompletedSprint(state, "easy", 1);
    expect(completed.elapsedMs).toBe(0);
    expect(completed.metrics.wpmTenths).toBe(0);
    expect(completed.metrics.grossWpmTenths).toBe(0);
    expect(completed.metrics.accuracyBps).toBe(10_000);
    expect(completed.buckets).toHaveLength(1);
    expect(WpmBucketSchema.safeParse(completed.buckets[0]).success).toBe(true);
    expect(TelemetrySummarySchema.safeParse(completed.telemetry).success).toBe(
      true,
    );
  });
});

describe("strict_word_lock mode", () => {
  it("blocks Space on incomplete or erroneous words, allows advancing once fixed, and finishes only on exact prompt completion", () => {
    let state = createTypingState("cat dog", "strict_word_lock");

    // Incomplete word "ca" -> Space must NOT advance
    state = typeSequence(state, ["c", "a"], 1000, 100);
    const blockedIncomplete = applyKeystroke(state, {
      key: " ",
      timestampMs: 1200,
    });
    expect(blockedIncomplete.currentWordIndex).toBe(0);
    expect(blockedIncomplete.currentInput).toBe("ca");

    // Typo "cax" -> Space must NOT advance
    state = applyKeystroke(blockedIncomplete, { key: "x", timestampMs: 1300 });
    const blockedTypo = applyKeystroke(state, { key: " ", timestampMs: 1400 });
    expect(blockedTypo.currentWordIndex).toBe(0);
    expect(blockedTypo.currentInput).toBe("cax");

    // Fix typo with Backspace + 't', then Space advances to word 1
    state = typeSequence(blockedTypo, ["Backspace", "t", " "], 1500, 100);
    expect(state.currentWordIndex).toBe(1);
    expect(state.completedInputs).toEqual(["cat"]);
    expect(state.correctedErrors).toBe(1);
    expect(state.uncorrectedErrors).toBe(0);

    // Final word with typo "dox" must NOT finish, and Space must NOT finish it
    state = typeSequence(state, ["d", "o", "x"], 1800, 100);
    expect(state.status).toBe("running");
    const blockedFinalSpace = applyKeystroke(state, {
      key: " ",
      timestampMs: 2100,
    });
    expect(blockedFinalSpace.status).toBe("running");

    // Fix final char -> finishes with exact prompt match
    state = typeSequence(blockedFinalSpace, ["Backspace", "g"], 2200, 100);
    expect(state.status).toBe("finished");
    expect(state.finishedAtMs).toBe(2300);
    expect(state.correctChars).toBe("cat dog".length);
    expect(state.uncorrectedErrors).toBe(0);
    expect(state.correctedErrors).toBe(2);
  });
});

describe("buildWpmBuckets & buildCompletedSprint", () => {
  it("builds monotonically ordered 1-second buckets with per-second error counts", () => {
    const idle = createTypingState("hello world", "free_flow");
    expect(buildWpmBuckets(idle, 1000)).toEqual([]);

    // 3-second run starting at t=1000ms:
    // Second 1 [1000..2000): 'h','x'(err),'l','l','o'
    // Second 2 [2000..3000): ' ','w','o'
    // Second 3 [3000..4000]: 'r','z'(err),'d' (finishes at 3800)
    const events: Array<{ key: string; timestampMs: number }> = [
      { key: "h", timestampMs: 1000 },
      { key: "x", timestampMs: 1200 },
      { key: "l", timestampMs: 1400 },
      { key: "l", timestampMs: 1600 },
      { key: "o", timestampMs: 1800 },
      { key: " ", timestampMs: 2100 },
      { key: "w", timestampMs: 2400 },
      { key: "o", timestampMs: 2700 },
      { key: "r", timestampMs: 3100 },
      { key: "z", timestampMs: 3400 },
      { key: "d", timestampMs: 3800 },
    ];

    let state = idle;
    for (const ev of events) {
      state = applyKeystroke(state, ev);
    }
    state = recordPasteBlocked(state);

    const buckets = buildWpmBuckets(state, 3800);
    expect(buckets).toHaveLength(3);
    expect(buckets.map((b) => b.second)).toEqual([1, 2, 3]);
    expect(buckets.map((b) => b.errors)).toEqual([1, 0, 1]);
    for (const bucket of buckets) {
      expect(WpmBucketSchema.safeParse(bucket).success).toBe(true);
      expect(Number.isFinite(bucket.wpmTenths)).toBe(true);
    }

    const completed = buildCompletedSprint(state, "easy", 42);
    expect(completed.difficulty).toBe("easy");
    expect(completed.promptSeed).toBe(42);
    expect(completed.elapsedMs).toBe(2800);
    expect(completed.metrics.wpmTenths).toBeGreaterThan(0);
    expect(completed.metrics.accuracyBps).toBe(Math.round((9 / 11) * 10_000));
    expect(completed.buckets).toEqual(buckets);
    expect(completed.hardestWords.length).toBeGreaterThan(0);
    expect(completed.hardestWords.length).toBeLessThanOrEqual(3);
    for (const word of completed.hardestWords) {
      expect(WordTimingSchema.safeParse(word).success).toBe(true);
    }
    expect(TelemetrySummarySchema.safeParse(completed.telemetry).success).toBe(
      true,
    );
    expect(completed.telemetry.pasteBlockedCount).toBe(1);
    expect(completed.uncorrectedErrors).toBe(2);
    expect(completed.correctedErrors).toBe(0);
  });

  it("keeps final bucket WPM aligned with metrics.wpmTenths when backspacing a previously-correct character", () => {
    // Type "theur" for "their" ('r' at index 4 is correct), backspace over 'r' and 'u', then type "ir"
    let state = createTypingState("their dog", "strict_word_lock");
    state = typeSequence(
      state,
      [
        "t",
        "h",
        "e",
        "u",
        "r",
        "Backspace",
        "Backspace",
        "i",
        "r",
        " ",
        "d",
        "o",
        "g",
      ],
      1000,
      200,
    );

    expect(state.status).toBe("finished");
    expect(state.correctChars).toBe("their dog".length);

    const completed = buildCompletedSprint(state, "easy", 7);
    const lastBucket = completed.buckets[completed.buckets.length - 1];
    expect(lastBucket).toBeDefined();
    expect(lastBucket!.wpmTenths).toBe(completed.metrics.wpmTenths);
  });

  it("keeps correctChars and final bucket WPM aligned on early Space in free_flow", () => {
    // Press Space early on non-final word "hello" after typing "he" (3 skipped chars), then type "world"
    let state = createTypingState("hello world", "free_flow");
    state = typeSequence(
      state,
      ["h", "e", " ", "w", "o", "r", "l", "d"],
      1000,
      250,
    );

    expect(state.status).toBe("finished");
    // 'h','e' (2) + no credit for premature Space (0) + 'w','o','r','l','d' (5) = 7
    expect(state.correctChars).toBe(7);
    expect(state.uncorrectedErrors).toBe(3);

    const completed = buildCompletedSprint(state, "easy", 9);
    const lastBucket = completed.buckets[completed.buckets.length - 1];
    expect(lastBucket).toBeDefined();
    expect(lastBucket!.wpmTenths).toBe(completed.metrics.wpmTenths);
  });
});

describe("isPrintableCharacterKey, offsets, and computeLiveSprintStats", () => {
  it("distinguishes printable non-space single characters from Space and control/named keys", () => {
    expect(isPrintableCharacterKey("a")).toBe(true);
    expect(isPrintableCharacterKey("Z")).toBe(true);
    expect(isPrintableCharacterKey("!")).toBe(true);
    expect(isPrintableCharacterKey(" ")).toBe(false);
    expect(isPrintableCharacterKey("Backspace")).toBe(false);
    expect(isPrintableCharacterKey("Enter")).toBe(false);
    expect(isPrintableCharacterKey("\n")).toBe(false);
    expect(isPrintableCharacterKey("\x7f")).toBe(false);
    expect(isPrintableCharacterKey("")).toBe(false);
  });

  it("computes idle, active, raceStartMsOverride, and finished live sprint stats", () => {
    const idle = createTypingState("hello world", "free_flow");
    const offsets = buildWordStartOffsets(idle.words);
    expect(offsets).toEqual([0, 6]);

    // Idle singleplayer returns zeroed defaults
    expect(
      computeLiveSprintStats({
        state: idle,
        completedSprint: null,
        tickNowMs: 1500,
      }),
    ).toEqual({
      wpm: 0,
      wpmTenths: 0,
      accuracyPercent: 100,
      accuracyBps: 10_000,
      progressPercent: 0,
      elapsedSec: 0,
      charIndex: 0,
    });

    // Idle keystrokes suppressed for <250ms WPM warm-up; raceStartMsOverride clocks multiplayer elapsed time
    const first = applyKeystroke(idle, { key: "h", timestampMs: 1000 });
    expect(
      computeLiveSprintStats({
        state: first,
        completedSprint: null,
        tickNowMs: 1100,
      }),
    ).toMatchObject({
      wpm: 0,
      wpmTenths: 0,
      elapsedSec: 0,
      charIndex: 1,
    });

    const typedWord1 = typeSequence(
      idle,
      ["h", "e", "l", "l", "o", " ", "w", "o"],
      2000,
      250,
    );
    expect(computeTypingCharIndex(typedWord1)).toBe(8);
    expect(computeTypingCharIndex(typedWord1, offsets)).toBe(8);

    const active = computeLiveSprintStats({
      state: typedWord1,
      completedSprint: null,
      tickNowMs: 5000,
      raceStartMsOverride: 1000,
      wordStartOffsets: offsets,
    });
    expect(active.elapsedSec).toBe(4);
    expect(active.wpmTenths).toBeGreaterThan(0);
    expect(active.wpm).toBe(active.wpmTenths / 10);
    expect(active.accuracyBps).toBe(10_000);
    expect(active.progressPercent).toBe(70);
    expect(active.charIndex).toBe(8);

    // Finished state reports completedSprint metrics and 100% progress
    const finishedState = typeSequence(
      typedWord1,
      ["r", "l", "d"],
      4000,
      250,
    );
    const completed = buildCompletedSprint(finishedState, "easy", 42);
    const finishedStats = computeLiveSprintStats({
      state: finishedState,
      completedSprint: completed,
      tickNowMs: 9999,
      wordStartOffsets: offsets,
    });
    expect(finishedStats).toEqual({
      wpm: completed.metrics.wpmTenths / 10,
      wpmTenths: completed.metrics.wpmTenths,
      accuracyPercent: completed.metrics.accuracyBps / 100,
      accuracyBps: completed.metrics.accuracyBps,
      progressPercent: 100,
      elapsedSec: Math.floor(completed.elapsedMs / 1000),
      charIndex: "hello world".length,
    });
  });
});
