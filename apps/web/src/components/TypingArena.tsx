"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import {
  SinglePlayerFinishResponseSchema,
  SinglePlayerStartResponseSchema,
  applyKeystroke,
  buildCompletedSprint,
  buildWpmBuckets,
  calculateMetrics,
  createTypingState,
  generatePrompt,
  recordPasteBlocked,
  type CompletedSprint,
  type Difficulty,
  type GeneratedPrompt,
  type LayoutConfig,
  type SinglePlayerStartResponse,
  type TypingState,
} from "@typing-game/shared";
import { usePreferences } from "./PreferencesProvider";
import { LiveHud } from "./LiveHud";
import { MatchResults, type MatchSettlementStatus } from "./MatchResults";
import { useAuthSession } from "../lib/auth-client";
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

// Single zero-width sentinel character kept in the hidden input so mobile/IME
// virtual keyboards still emit an input/change event when Backspace is pressed.
const INPUT_SENTINEL = "\u200B";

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
  const { user } = useAuthSession();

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
  const [settlement, setSettlement] = useState<
    MatchSettlementStatus | undefined
  >(undefined);
  const [isFocused, setIsFocused] = useState<boolean>(true);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const summaryRef = useRef<HTMLElement | null>(null);
  const typingStateRef = useRef<TypingState>(typingState);
  const difficultyRef = useRef<Difficulty>(difficulty);
  difficultyRef.current = difficulty;
  const userRef = useRef(user);
  userRef.current = user;
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const runIdRef = useRef<number>(0);
  const signedSessionRef = useRef<SinglePlayerStartResponse | null>(null);
  const sessionRequestGenRef = useRef<number>(0);
  const startAbortRef = useRef<AbortController | null>(null);
  const finishAbortRef = useRef<AbortController | null>(null);

  const clearActiveInterval = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const requestSignedSession = useCallback((targetDifficulty: Difficulty) => {
    const activeUser = userRef.current;
    if (!activeUser) {
      return;
    }

    startAbortRef.current?.abort();
    const controller = new AbortController();
    startAbortRef.current = controller;
    sessionRequestGenRef.current += 1;
    const gen = sessionRequestGenRef.current;
    const expectedUserId = activeUser.id;

    void (async () => {
      try {
        const response = await fetch("/api/singleplayer/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ difficulty: targetDifficulty }),
          signal: controller.signal,
        });

        if (
          gen !== sessionRequestGenRef.current ||
          userRef.current?.id !== expectedUserId
        ) {
          return;
        }

        if (!response.ok) {
          return;
        }

        const json: unknown = await response.json();
        const parsed = SinglePlayerStartResponseSchema.safeParse(json);
        if (
          !parsed.success ||
          gen !== sessionRequestGenRef.current ||
          userRef.current?.id !== expectedUserId
        ) {
          return;
        }

        // Never overwrite an active or finished sprint if the user already started typing.
        if (typingStateRef.current.status !== "idle") {
          return;
        }

        signedSessionRef.current = parsed.data;
        const serverPrompt = generatePrompt(
          parsed.data.difficulty,
          parsed.data.promptSeed,
        );
        const freshState = createTypingState(serverPrompt.text, "free_flow");
        typingStateRef.current = freshState;

        setDifficulty(parsed.data.difficulty);
        setPrompt(serverPrompt);
        setTypingState(freshState);
        setTickNowMs(null);
        setCompletedSprint(null);
      } catch {
        // Ignore aborts and transient network failures; user can still type locally.
      }
    })();
  }, []);

  const userId = user?.id ?? null;

  // Request a server-issued signed sprint seed/token for authenticated users (zero fetch calls for guests).
  useEffect(() => {
    if (!userId) {
      sessionRequestGenRef.current += 1;
      startAbortRef.current?.abort();
      startAbortRef.current = null;
      finishAbortRef.current?.abort();
      finishAbortRef.current = null;
      signedSessionRef.current = null;
      setSettlement(undefined);
      return;
    }

    if (
      typingStateRef.current.status === "idle" &&
      signedSessionRef.current === null
    ) {
      requestSignedSession(difficultyRef.current);
    }
  }, [userId, requestSignedSession]);

  // Abort any in-flight settlement requests on unmount.
  useEffect(() => {
    return () => {
      sessionRequestGenRef.current += 1;
      startAbortRef.current?.abort();
      finishAbortRef.current?.abort();
    };
  }, []);

  const syncInputCaretToSentinelEnd = useCallback(() => {
    const input = inputRef.current;
    if (!input || document.activeElement !== input) {
      return;
    }
    try {
      input.setSelectionRange(INPUT_SENTINEL.length, INPUT_SENTINEL.length);
    } catch {
      // Ignore selection range errors on unsupported inputs/environments.
    }
  }, []);

  const focusTypingInput = useCallback(() => {
    inputRef.current?.focus({ preventScroll: true });
    syncInputCaretToSentinelEnd();
  }, [syncInputCaretToSentinelEnd]);

  // Focus typing input on mount and whenever a fresh prompt is committed (including restart from finished).
  useEffect(() => {
    focusTypingInput();
  }, [prompt, focusTypingInput]);

  // Move focus to the finished summary so Tab + Enter lands directly on Next Sprint instead of falling back to body.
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
      sessionRequestGenRef.current += 1;
      startAbortRef.current?.abort();
      startAbortRef.current = null;
      finishAbortRef.current?.abort();
      finishAbortRef.current = null;
      signedSessionRef.current = null;

      const freshState = createTypingState(nextPrompt.text, "free_flow");
      typingStateRef.current = freshState;
      difficultyRef.current = nextDifficulty;

      setDifficulty(nextDifficulty);
      setPrompt(nextPrompt);
      setTypingState(freshState);
      setTickNowMs(null);
      setCompletedSprint(null);
      setSettlement(undefined);

      if (userRef.current !== null) {
        requestSignedSession(nextDifficulty);
      }
    },
    [clearActiveInterval, requestSignedSession],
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

  const commitKeystroke = useCallback(
    (key: string, now: number) => {
      const prev = typingStateRef.current;
      if (prev.status === "finished") {
        return;
      }

      const next = applyKeystroke(prev, { key, timestampMs: now });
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

        if (userRef.current !== null) {
          const activeSession = signedSessionRef.current;
          signedSessionRef.current = null;

          if (
            !activeSession ||
            activeSession.difficulty !== difficulty ||
            activeSession.promptSeed !== prompt.seed
          ) {
            setSettlement({ status: "error" });
          } else {
            const finishRunId = runIdRef.current;
            finishAbortRef.current?.abort();
            const controller = new AbortController();
            finishAbortRef.current = controller;

            setSettlement({ status: "saving" });

            void (async () => {
              try {
                const response = await fetch("/api/singleplayer/finish", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    token: activeSession.token,
                    correctChars: next.correctChars,
                    totalTypedChars: next.totalTypedChars,
                    correctKeystrokes: next.correctKeystrokes,
                    totalKeystrokes: next.totalKeystrokes,
                    clientDurationMs: Math.round(result.elapsedMs),
                    telemetrySummary: result.telemetry,
                  }),
                  signal: controller.signal,
                });

                if (runIdRef.current !== finishRunId) {
                  return;
                }

                if (!response.ok) {
                  setSettlement({ status: "error" });
                  return;
                }

                const json: unknown = await response.json();
                const parsed = SinglePlayerFinishResponseSchema.safeParse(json);
                if (runIdRef.current !== finishRunId) {
                  return;
                }

                if (!parsed.success) {
                  setSettlement({ status: "error" });
                  return;
                }

                setSettlement({
                  status: "saved",
                  isNewPersonalBest: parsed.data.isNewPersonalBest,
                  isRanked: parsed.data.isRanked,
                  flagged: parsed.data.flagged,
                });
              } catch {
                if (
                  runIdRef.current === finishRunId &&
                  !controller.signal.aborted
                ) {
                  setSettlement({ status: "error" });
                }
              }
            })();
          }
        }
      }
    },
    [clearActiveInterval, difficulty, onComplete, prompt.seed, visual.soundEnabled],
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
        // Unidentified/Process keys from mobile/IME virtual keyboards fall through to onChange.
        return;
      }

      if (typingStateRef.current.status === "finished") {
        return;
      }

      event.preventDefault();
      commitKeystroke(event.key, Date.now());
    },
    [commitKeystroke],
  );

  const handleInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      if (typingStateRef.current.status === "finished") {
        return;
      }

      const nativeEvent = event.nativeEvent as Event & { inputType?: string };
      const inputType = nativeEvent.inputType ?? "";

      if (inputType === "insertFromPaste" || inputType === "insertFromDrop") {
        recordBlockedPasteAttempt();
        queueMicrotask(syncInputCaretToSentinelEnd);
        return;
      }

      const rawValue = event.target.value;
      if (rawValue === INPUT_SENTINEL) {
        return;
      }

      const now = Date.now();
      if (
        rawValue.length < INPUT_SENTINEL.length ||
        inputType === "deleteContentBackward" ||
        inputType === "deleteWordBackward"
      ) {
        commitKeystroke("Backspace", now);
        queueMicrotask(syncInputCaretToSentinelEnd);
        return;
      }

      const inserted = rawValue.replaceAll(INPUT_SENTINEL, "");
      for (const char of Array.from(inserted)) {
        if (isHandledTypingKey(char)) {
          commitKeystroke(char, now);
        }
      }

      queueMicrotask(syncInputCaretToSentinelEnd);
    },
    [commitKeystroke, recordBlockedPasteAttempt, syncInputCaretToSentinelEnd],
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
  const isFinished =
    typingState.status === "finished" && completedSprint !== null;
  const wordCountLabel = `${typingState.words.length} words`;
  const showDifficultyHint = activeDifficultyMeta.hint !== wordCountLabel;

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

      {!isFinished ? (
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
              {wordCountLabel}
              {showDifficultyHint ? ` (${activeDifficultyMeta.hint})` : ""}
            </span>
          </div>
        </div>
      ) : null}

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
          {isFinished ? (
            <MatchResults
              ref={summaryRef}
              summary={completedSprint}
              sparklinePosition={activeLayout.sparklinePosition}
              settlement={settlement}
              onRestart={handleRestart}
              onChangeDifficulty={handleDifficultyChange}
            />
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
                value={INPUT_SENTINEL}
                onChange={handleInputChange}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                onDrop={handleDrop}
                onFocus={() => {
                  setIsFocused(true);
                  syncInputCaretToSentinelEnd();
                }}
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

          {!isFinished ? (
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
          ) : null}
        </div>

        {isRightRaceTrack ? <RaceTrackPreviewSlot position="right" /> : null}
      </div>
    </div>
  );
}
