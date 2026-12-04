"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import {
  MIN_RANKED_ACCURACY_BPS,
  applyKeystroke,
  buildCompletedSprint,
  buildWpmBuckets,
  calculateMetrics,
  createTypingState,
  generatePrompt,
  recordPasteBlocked,
  type CompletedSprint,
  type ComputedMetrics,
  type Difficulty,
  type GeneratedPrompt,
  type LayoutConfig,
  type TypingState,
} from "@typing-game/shared";
import { usePreferences } from "./PreferencesProvider";
import { LiveHud } from "./LiveHud";
import { playKeyClick } from "../lib/sound";

export interface TypingArenaProps {
  initialSeed?: number;
  initialDifficulty?: Difficulty;
  onComplete?: (result: CompletedSprint) => void;
}

const DEFAULT_INITIAL_SEED = 104729;

const DIFFICULTIES: readonly { id: Difficulty; label: string; hint: string }[] = [
  { id: "easy", label: "Easy", hint: "30 words" },
  { id: "medium", label: "Medium", hint: "45 words" },
  { id: "hard", label: "Hard", hint: "Passage" },
];

const BOX_WIDTH_CLASS: Record<LayoutConfig["typingBoxWidth"], string> = {
  narrow: "max-w-2xl",
  standard: "max-w-4xl",
  wide: "max-w-6xl",
};

const CONTROL_CHAR_RE = /[\x00-\x1F\x7F]/;

function isHandledTypingKey(key: string): boolean {
  if (key === "Backspace" || key === " ") {
    return true;
  }
  return key.length === 1 && !CONTROL_CHAR_RE.test(key);
}

function generateRandomSeed(previousSeed: number): number {
  let candidate: number;
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.getRandomValues === "function"
  ) {
    const buffer = new Uint32Array(1);
    crypto.getRandomValues(buffer);
    candidate = buffer[0] ?? 1;
  } else {
    candidate = (Math.floor(Math.random() * 0xffffffff) >>> 0) || 1;
  }
  return candidate === previousSeed ? ((candidate + 1) >>> 0) || 1 : candidate;
}

function generateFreshPrompt(
  targetDifficulty: Difficulty,
  previousPrompt: GeneratedPrompt,
): GeneratedPrompt {
  let seed = generateRandomSeed(previousPrompt.seed);
  let next = generatePrompt(targetDifficulty, seed);

  for (let attempt = 0; attempt < 8 && next.text === previousPrompt.text; attempt += 1) {
    seed = ((seed + 1) >>> 0) || 1;
    next = generatePrompt(targetDifficulty, seed);
  }

  return next;
}

function formatEligibilityLabel(metrics: ComputedMetrics): string {
  if (metrics.isLeaderboardEligible) {
    return "Ranked Eligible";
  }

  const reasons: string[] = [];
  if (metrics.accuracyBps < MIN_RANKED_ACCURACY_BPS) {
    reasons.push("< 85% accuracy");
  }
  if (!metrics.isPlausible) {
    reasons.push("implausible speed");
  }

  return reasons.length > 0 ? `Unranked (${reasons.join(", ")})` : "Unranked";
}

function RaceTrackPreviewSlot({
  position,
}: {
  position: Exclude<LayoutConfig["raceTrackPosition"], "hidden">;
}) {
  if (position === "inline-only") {
    return (
      <div
        data-testid="race-track-preview-slot"
        data-race-track-position={position}
        className="flex items-center justify-between rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface)]/60 px-3.5 py-2 text-xs text-[var(--muted)]"
      >
        <span>Inline rival cursors active (Multiplayer race view)</span>
        <span className="font-mono text-[11px] text-[var(--accent)]">
          inline-only
        </span>
      </div>
    );
  }

  return (
    <aside
      aria-label="Race track layout preview slot"
      data-testid="race-track-preview-slot"
      data-race-track-position={position}
      className="flex flex-col justify-between gap-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)]/60 p-4 text-xs text-[var(--muted)]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-[var(--text)]">Race Track Slot</span>
        <span className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--accent)]">
          {position}
        </span>
      </div>
      <div className="space-y-1.5" aria-hidden="true">
        <div className="h-1.5 w-3/4 rounded-full bg-[var(--accent)]/40" />
        <div className="h-1.5 w-1/2 rounded-full bg-[var(--border)]" />
      </div>
      <p className="text-[11px] leading-relaxed">
        Live rival progress bars render here during multiplayer races.
      </p>
    </aside>
  );
}

/**
 * Keyboard-first Single Player Passage Sprint arena.
 * Mounts directly into a ready-to-type Free-Flow prompt with live 1-second telemetry.
 */
export function TypingArena({
  initialSeed,
  initialDifficulty = "easy",
  onComplete,
}: TypingArenaProps) {
  const { visual, activeLayout, isPreviewingPro, cancelProPreview } =
    usePreferences();

  const [difficulty, setDifficulty] = useState<Difficulty>(initialDifficulty);
  const [prompt, setPrompt] = useState<GeneratedPrompt>(() =>
    generatePrompt(initialDifficulty, initialSeed ?? DEFAULT_INITIAL_SEED),
  );
  const [typingState, setTypingState] = useState<TypingState>(() =>
    createTypingState(prompt.text, "free_flow"),
  );
  const [tickNowMs, setTickNowMs] = useState<number | null>(null);
  const [completedSprint, setCompletedSprint] =
    useState<CompletedSprint | null>(null);
  const [isFocused, setIsFocused] = useState<boolean>(true);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const summaryRef = useRef<HTMLElement | null>(null);
  const typingStateRef = useRef<TypingState>(typingState);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const runIdRef = useRef<number>(0);

  const clearActiveInterval = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const focusTypingInput = useCallback(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  // Focus typing input on mount and whenever a fresh prompt is committed (including restart from finished).
  useEffect(() => {
    focusTypingInput();
  }, [prompt, focusTypingInput]);

  // Move focus to the finished summary so Tab + Enter lands directly on Restart instead of falling back to body.
  useEffect(() => {
    if (typingState.status === "finished") {
      summaryRef.current?.focus({ preventScroll: true });
    }
  }, [typingState.status]);

  // 1-second live telemetry ticker while the sprint is running.
  useEffect(() => {
    if (typingState.status !== "running" || typingState.startedAtMs === null) {
      clearActiveInterval();
      return;
    }

    const activeRunId = runIdRef.current;
    clearActiveInterval();
    intervalRef.current = setInterval(() => {
      if (runIdRef.current !== activeRunId) {
        return;
      }
      setTickNowMs(Date.now());
    }, 1000);

    return () => {
      clearActiveInterval();
    };
  }, [typingState.status, typingState.startedAtMs, clearActiveInterval]);

  const resetSprint = useCallback(
    (nextDifficulty: Difficulty, nextPrompt: GeneratedPrompt) => {
      clearActiveInterval();
      runIdRef.current += 1;

      const freshState = createTypingState(nextPrompt.text, "free_flow");
      typingStateRef.current = freshState;

      setDifficulty(nextDifficulty);
      setPrompt(nextPrompt);
      setTypingState(freshState);
      setTickNowMs(null);
      setCompletedSprint(null);
    },
    [clearActiveInterval],
  );

  const handleDifficultyChange = useCallback(
    (nextDifficulty: Difficulty) => {
      const nextPrompt = generateFreshPrompt(nextDifficulty, prompt);
      resetSprint(nextDifficulty, nextPrompt);
    },
    [prompt, resetSprint],
  );

  const handleRestart = useCallback(() => {
    const nextPrompt = generateFreshPrompt(difficulty, prompt);
    resetSprint(difficulty, nextPrompt);
  }, [difficulty, prompt, resetSprint]);

  const recordBlockedPasteAttempt = useCallback(() => {
    const prev = typingStateRef.current;
    if (prev.status === "finished") {
      return;
    }
    const next = recordPasteBlocked(prev);
    typingStateRef.current = next;
    setTypingState(next);
  }, []);

  const handlePaste = useCallback(
    (event: ClipboardEvent<HTMLInputElement>) => {
      event.preventDefault();
      event.stopPropagation();
      recordBlockedPasteAttempt();
    },
    [recordBlockedPasteAttempt],
  );

  const handleDrop = useCallback(
    (event: DragEvent<HTMLInputElement>) => {
      event.preventDefault();
      event.stopPropagation();
      recordBlockedPasteAttempt();
    },
    [recordBlockedPasteAttempt],
  );

  const handleContainerDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      if (event.target === inputRef.current) {
        return;
      }
      recordBlockedPasteAttempt();
    },
    [recordBlockedPasteAttempt],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Tab") {
        // Allow native Tab traversal directly to the Restart button right after this input.
        return;
      }

      if (event.ctrlKey || event.metaKey || event.altKey) {
        // Never treat modifier shortcuts as typed errors; let browser paste fire onPaste.
        return;
      }

      if (!isHandledTypingKey(event.key)) {
        return;
      }

      const prev = typingStateRef.current;
      if (prev.status === "finished") {
        return;
      }

      event.preventDefault();

      const now = Date.now();
      const next = applyKeystroke(prev, { key: event.key, timestampMs: now });
      if (next === prev) {
        return;
      }

      typingStateRef.current = next;
      setTypingState(next);
      setTickNowMs(now);

      if (visual.soundEnabled) {
        const isErrorKeystroke =
          next.errorTimestampsMs.length > prev.errorTimestampsMs.length;
        playKeyClick(isErrorKeystroke ? "error" : "normal");
      }

      if (next.status === "finished") {
        clearActiveInterval();
        const result = buildCompletedSprint(next, difficulty, prompt.seed);
        setCompletedSprint(result);
        onComplete?.(result);
      }
    },
    [clearActiveInterval, difficulty, onComplete, prompt.seed, visual.soundEnabled],
  );

  const liveStats = useMemo(() => {
    if (typingState.status === "finished" && completedSprint) {
      return {
        wpm: completedSprint.metrics.wpmTenths / 10,
        accuracyPercent: completedSprint.metrics.accuracyBps / 100,
        progressPercent: 100,
        elapsedSec: Math.floor(completedSprint.elapsedMs / 1000),
        bucketCount: completedSprint.buckets.length,
      };
    }

    if (typingState.status === "idle" || typingState.startedAtMs === null) {
      return {
        wpm: 0,
        accuracyPercent: 100,
        progressPercent: 0,
        elapsedSec: 0,
        bucketCount: 0,
      };
    }

    const lastKeystrokeMs =
      typingState.keystrokeTimestampsMs[
        typingState.keystrokeTimestampsMs.length - 1
      ] ?? typingState.startedAtMs;
    const effectiveNowMs = Math.max(
      tickNowMs ?? typingState.startedAtMs,
      lastKeystrokeMs,
    );
    const elapsedMs = Math.max(0, effectiveNowMs - typingState.startedAtMs);
    const elapsedSec = Math.floor(elapsedMs / 1000);

    const computed = calculateMetrics({
      correctChars: typingState.correctChars,
      totalTypedChars: typingState.totalTypedChars,
      correctKeystrokes: typingState.correctKeystrokes,
      totalKeystrokes: typingState.totalKeystrokes,
      elapsedMs,
    });

    const buckets = buildWpmBuckets(typingState, effectiveNowMs);

    const activeTargetLength = Math.max(
      1,
      (typingState.words[typingState.currentWordIndex] ?? "").length,
    );
    const partialWordProgress = Math.min(
      1,
      typingState.currentInput.length / activeTargetLength,
    );
    const progressPercent =
      typingState.words.length === 0
        ? 0
        : Math.min(
            99,
            Math.round(
              ((typingState.currentWordIndex + partialWordProgress) /
                typingState.words.length) *
                100,
            ),
          );

    return {
      wpm: elapsedMs < 250 ? 0 : computed.wpmTenths / 10,
      accuracyPercent: computed.accuracyBps / 100,
      progressPercent,
      elapsedSec,
      bucketCount: buckets.length,
    };
  }, [completedSprint, tickNowMs, typingState]);

  const activeDifficultyMeta =
    DIFFICULTIES.find((item) => item.id === difficulty) ?? DIFFICULTIES[0]!;

  const raceTrackPreviewPosition =
    isPreviewingPro && activeLayout.raceTrackPosition !== "hidden"
      ? activeLayout.raceTrackPosition
      : null;
  const isRightRaceTrack = raceTrackPreviewPosition === "right";

  const caretTransitionClass = visual.smoothCaret
    ? "transition-all duration-100 ease-out"
    : "";

  return (
    <div
      data-testid="typing-arena"
      data-status={typingState.status}
      data-difficulty={difficulty}
      data-box-width={activeLayout.typingBoxWidth}
      data-caret-style={visual.caretStyle}
      data-smooth-caret={String(visual.smoothCaret)}
      data-paste-blocked-count={typingState.pasteBlockedCount}
      data-bucket-count={liveStats.bucketCount}
      className={`mx-auto flex w-full flex-col gap-6 ${BOX_WIDTH_CLASS[activeLayout.typingBoxWidth]}`}
    >
      {isPreviewingPro ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-4 py-2.5 text-xs sm:text-sm"
        >
          <p className="font-medium text-[var(--text)]">
            Previewing Pro Layout — Save in Settings or Exit Preview
          </p>
          <div className="flex items-center gap-2">
            <Link
              href="/settings"
              className="rounded-md border border-[var(--accent)]/50 bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--accent)] transition-colors hover:bg-[var(--surface-alt)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Settings
            </Link>
            <button
              type="button"
              onClick={cancelProPreview}
              className="rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-1 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Exit Preview
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Difficulty"
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1"
        >
          {DIFFICULTIES.map((tier) => {
            const isSelected = difficulty === tier.id;
            return (
              <button
                key={tier.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleDifficultyChange(tier.id)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  isSelected
                    ? "bg-[var(--surface-alt)] text-[var(--accent)]"
                    : "text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                {tier.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
          <span>Free-Flow</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {typingState.words.length} words ({activeDifficultyMeta.hint})
          </span>
        </div>
      </div>

      <LiveHud
        wpm={liveStats.wpm}
        accuracyPercent={liveStats.accuracyPercent}
        progressPercent={liveStats.progressPercent}
        elapsedSec={liveStats.elapsedSec}
        showWpm={visual.showLiveWpm}
        showAccuracy={visual.showLiveAccuracy}
        density={activeLayout.hudDensity}
      />

      {raceTrackPreviewPosition !== null &&
      raceTrackPreviewPosition !== "right" ? (
        <RaceTrackPreviewSlot position={raceTrackPreviewPosition} />
      ) : null}

      <div
        className={
          isRightRaceTrack
            ? "grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_16rem]"
            : "flex flex-col gap-5"
        }
      >
        <div className="flex flex-col gap-4">
          {typingState.status === "finished" && completedSprint ? (
            <section
              ref={summaryRef}
              tabIndex={-1}
              aria-label="Sprint summary"
              data-testid="sprint-summary"
              className="flex flex-col gap-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 outline-none sm:p-8"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-4">
                <div>
                  <h2 className="text-base font-semibold tracking-tight text-[var(--text)]">
                    Sprint Complete
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--muted)]">
                    {activeDifficultyMeta.label} · Free-Flow · Seed #
                    {completedSprint.promptSeed}
                  </p>
                </div>

                <span
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                    completedSprint.metrics.isLeaderboardEligible
                      ? "border-[var(--accent)]/40 bg-[var(--accent)]/10 text-[var(--accent)]"
                      : "border-[var(--error)]/40 bg-[var(--error)]/10 text-[var(--error)]"
                  }`}
                >
                  {formatEligibilityLabel(completedSprint.metrics)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/50 p-3.5">
                  <div className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
                    Net WPM
                  </div>
                  <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--accent)]">
                    {(completedSprint.metrics.wpmTenths / 10).toFixed(1)}
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/50 p-3.5">
                  <div className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
                    Accuracy
                  </div>
                  <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--text)]">
                    {(completedSprint.metrics.accuracyBps / 100).toFixed(1)}%
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/50 p-3.5">
                  <div className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
                    Gross WPM
                  </div>
                  <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--text)]">
                    {(completedSprint.metrics.grossWpmTenths / 10).toFixed(1)}
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/50 p-3.5">
                  <div className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
                    Time
                  </div>
                  <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--text)]">
                    {(completedSprint.elapsedMs / 1000).toFixed(1)}s
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[var(--muted)]">
                <span>
                  Corrected errors:{" "}
                  <strong className="font-medium tabular-nums text-[var(--text)]">
                    {completedSprint.correctedErrors}
                  </strong>
                </span>
                <span>
                  Uncorrected errors:{" "}
                  <strong className="font-medium tabular-nums text-[var(--text)]">
                    {completedSprint.uncorrectedErrors}
                  </strong>
                </span>
                {completedSprint.telemetry.pasteBlockedCount > 0 ? (
                  <span className="text-[var(--error)]">
                    Paste blocked:{" "}
                    <strong className="font-medium tabular-nums">
                      {completedSprint.telemetry.pasteBlockedCount}
                    </strong>
                  </span>
                ) : null}
              </div>

              {completedSprint.hardestWords.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[var(--muted)]">Slowest words:</span>
                  {completedSprint.hardestWords.map((item) => (
                    <span
                      key={`${item.wordIndex}-${item.word}`}
                      className="rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-2 py-0.5 font-mono text-[var(--text)]"
                    >
                      {item.word}
                    </span>
                  ))}
                </div>
              ) : null}
            </section>
          ) : (
            <div
              onClick={focusTypingInput}
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleContainerDrop}
              className={`relative cursor-text select-none rounded-xl border bg-[var(--surface)] p-6 transition-colors sm:p-8 ${
                isFocused
                  ? "border-[var(--accent)]/40"
                  : "border-[var(--border)]"
              }`}
            >
              <input
                ref={inputRef}
                type="text"
                value=""
                onChange={() => {}}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                onDrop={handleDrop}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setIsFocused(false)}
                aria-label="Typing sprint input"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                className="sr-only"
              />

              <div
                aria-label="Typing prompt"
                className="flex flex-wrap gap-x-[0.55em] gap-y-[0.35em] tracking-[0.01em]"
                style={{
                  fontFamily: "var(--font-typing)",
                  fontSize: "var(--typing-font-size)",
                  lineHeight: "var(--typing-line-height)",
                }}
              >
                {typingState.words.map((targetWord, wordIndex) => {
                  const isCompleted = wordIndex < typingState.currentWordIndex;
                  const isActive = wordIndex === typingState.currentWordIndex;
                  const wordState = isCompleted
                    ? "completed"
                    : isActive
                      ? "active"
                      : "pending";

                  const typed = isCompleted
                    ? (typingState.completedInputs[wordIndex] ?? "")
                    : isActive
                      ? typingState.currentInput
                      : "";

                  const extraChars =
                    typed.length > targetWord.length
                      ? typed.slice(targetWord.length)
                      : "";

                  const hasCompletedError = isCompleted && typed !== targetWord;
                  const caretAtWordEnd =
                    isActive && typed.length >= targetWord.length;

                  return (
                    <span
                      key={`${prompt.seed}-${wordIndex}`}
                      data-word-index={wordIndex}
                      data-word-state={wordState}
                      data-word-error={hasCompletedError ? "true" : undefined}
                      className={`inline-flex items-baseline ${
                        hasCompletedError
                          ? "border-b border-[var(--error)]/60"
                          : ""
                      }`}
                    >
                      {Array.from(targetWord).map((expectedChar, charIndex) => {
                        let charState: "pending" | "correct" | "error" =
                          "pending";
                        if (charIndex < typed.length) {
                          charState =
                            typed[charIndex] === expectedChar
                              ? "correct"
                              : "error";
                        } else if (isCompleted) {
                          charState = "error";
                        }

                        const isCaretTarget =
                          isActive && charIndex === typed.length;

                        const stateColorClass =
                          charState === "correct"
                            ? "text-[var(--text)]"
                            : charState === "error"
                              ? "text-[var(--error)]"
                              : "text-[var(--muted)]";

                        const blockCaretClass =
                          isCaretTarget && visual.caretStyle === "block"
                            ? `rounded-[2px] bg-[var(--caret)] !text-[var(--bg)] ${caretTransitionClass}`
                            : "";

                        const underlineCaretClass =
                          isCaretTarget && visual.caretStyle === "underline"
                            ? `border-b-2 border-[var(--caret)] ${caretTransitionClass}`
                            : "";

                        return (
                          <span
                            key={charIndex}
                            data-char-index={charIndex}
                            data-char-state={charState}
                            data-caret-active={
                              isCaretTarget ? "true" : undefined
                            }
                            className={`relative inline-block ${stateColorClass} ${blockCaretClass} ${underlineCaretClass}`}
                          >
                            {isCaretTarget && visual.caretStyle === "bar" ? (
                              <span
                                aria-hidden="true"
                                className={`pointer-events-none absolute -left-[1px] top-[0.15em] bottom-[0.15em] w-[2px] rounded-full bg-[var(--caret)] ${caretTransitionClass} ${
                                  typingState.status === "idle"
                                    ? "animate-pulse"
                                    : ""
                                }`}
                              />
                            ) : null}
                            {expectedChar}
                          </span>
                        );
                      })}

                      {extraChars.length > 0
                        ? Array.from(extraChars).map((extraChar, extraIdx) => (
                            <span
                              key={`extra-${extraIdx}`}
                              data-char-index={targetWord.length + extraIdx}
                              data-char-state="extra"
                              className="inline-block text-[var(--error)] opacity-80"
                            >
                              {extraChar}
                            </span>
                          ))
                        : null}

                      {caretAtWordEnd ? (
                        <span
                          aria-hidden="true"
                          data-caret-active="true"
                          className={`inline-block align-middle ${caretTransitionClass} ${
                            visual.caretStyle === "block"
                              ? "ml-[1px] h-[1.15em] w-[0.55em] rounded-[2px] bg-[var(--caret)]/80"
                              : visual.caretStyle === "underline"
                                ? "ml-[1px] h-[1.1em] w-[0.5em] border-b-2 border-[var(--caret)]"
                                : "ml-[1px] h-[1.15em] w-[2px] rounded-full bg-[var(--caret)]"
                          }`}
                        />
                      ) : null}
                    </span>
                  );
                })}
              </div>

              {prompt.attribution ? (
                <p className="mt-5 text-right text-xs italic text-[var(--muted)]">
                  — {prompt.attribution}
                </p>
              ) : null}

              {!isFocused ? (
                <div className="mt-4 flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/80 px-3 py-1.5 text-xs text-[var(--muted)]">
                  Click the prompt to resume typing
                </div>
              ) : null}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleRestart}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <span>Restart</span>
              </button>

              <span className="text-xs text-[var(--muted)]">
                <kbd className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                  Tab
                </kbd>{" "}
                +{" "}
                <kbd className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                  Enter
                </kbd>{" "}
                to restart
              </span>
            </div>

            {typingState.pasteBlockedCount > 0 ? (
              <span
                role="status"
                className="text-xs font-medium text-[var(--error)]"
              >
                Paste disabled for fair play
              </span>
            ) : null}
          </div>
        </div>

        {isRightRaceTrack ? <RaceTrackPreviewSlot position="right" /> : null}
      </div>
    </div>
  );
}
