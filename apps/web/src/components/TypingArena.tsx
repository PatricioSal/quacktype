"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  SinglePlayerBeginResponseSchema,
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
  type SinglePlayerStartResponse,
  type TypingState,
} from "@typing-game/shared";
import { usePreferences } from "./PreferencesProvider";
import { LiveHud } from "./LiveHud";
import { MatchResults, type MatchSettlementStatus } from "./MatchResults";
import { BOX_WIDTH_CLASS, TypingPrompt } from "./TypingPrompt";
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

// Refresh signed start tokens before they approach the server's 24h TTL.
const STALE_START_TOKEN_MS = 23 * 60 * 60 * 1000;

type SignedSessionStatus =
  | "guest"
  | "loading"
  | "ready"
  | "unranked_fallback";

function isStartTokenStale(
  session: SinglePlayerStartResponse | null,
  nowMs: number,
): boolean {
  return session !== null && nowMs - session.issuedAt > STALE_START_TOKEN_MS;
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

/**
 * Keyboard-first Single Player Passage Sprint arena.
 * Mounts directly into a ready-to-type Free-Flow prompt with live 1-second telemetry.
 */
export function TypingArena({
  initialSeed,
  initialDifficulty = "easy",
  onComplete,
}: TypingArenaProps) {
  const { visual, activeLayout } = usePreferences();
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
  const [signedSessionStatus, setSignedSessionStatus] =
    useState<SignedSessionStatus>(() => (user ? "loading" : "guest"));

  const summaryRef = useRef<HTMLElement | null>(null);
  const typingStateRef = useRef<TypingState>(typingState);
  const difficultyRef = useRef<Difficulty>(difficulty);
  difficultyRef.current = difficulty;
  const promptSeedRef = useRef<number>(prompt.seed);
  promptSeedRef.current = prompt.seed;
  const userRef = useRef(user);
  userRef.current = user;
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const runIdRef = useRef<number>(0);
  const signedSessionRef = useRef<SinglePlayerStartResponse | null>(null);
  const signedSessionStatusRef =
    useRef<SignedSessionStatus>(signedSessionStatus);
  signedSessionStatusRef.current = signedSessionStatus;
  const isUnrankedLocalRunRef = useRef<boolean>(false);
  const sessionRequestGenRef = useRef<number>(0);
  const prevUserIdRef = useRef<string | null>(null);
  const startAbortRef = useRef<AbortController | null>(null);
  const beginAbortRef = useRef<AbortController | null>(null);
  const beginPromiseRef = useRef<Promise<string | null> | null>(null);
  const finishAbortRef = useRef<AbortController | null>(null);

  const clearActiveInterval = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const abortSessionRequests = useCallback(() => {
    sessionRequestGenRef.current += 1;
    startAbortRef.current?.abort();
    startAbortRef.current = null;
    beginAbortRef.current?.abort();
    beginAbortRef.current = null;
    beginPromiseRef.current = null;
    finishAbortRef.current?.abort();
    finishAbortRef.current = null;
  }, []);

  const enterUnrankedFallback = useCallback(() => {
    isUnrankedLocalRunRef.current = true;
    signedSessionRef.current = null;
    signedSessionStatusRef.current = "unranked_fallback";
    setSignedSessionStatus("unranked_fallback");
  }, []);

  const requestSignedSession = useCallback(
    (targetDifficulty: Difficulty) => {
      const activeUser = userRef.current;
      if (!activeUser) {
        return;
      }

      abortSessionRequests();
      const controller = new AbortController();
      startAbortRef.current = controller;
      const gen = sessionRequestGenRef.current;
      const expectedUserId = activeUser.id;

      isUnrankedLocalRunRef.current = false;
      signedSessionRef.current = null;
      signedSessionStatusRef.current = "loading";
      setSignedSessionStatus("loading");

      void (async () => {
        try {
          const response = await fetch("/api/singleplayer/start", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ difficulty: targetDifficulty }),
            signal: controller.signal,
          });

          if (
            controller.signal.aborted ||
            gen !== sessionRequestGenRef.current ||
            userRef.current?.id !== expectedUserId
          ) {
            return;
          }

          if (!response.ok) {
            enterUnrankedFallback();
            return;
          }

          const json: unknown = await response.json();
          const parsed = SinglePlayerStartResponseSchema.safeParse(json);
          if (
            controller.signal.aborted ||
            gen !== sessionRequestGenRef.current ||
            userRef.current?.id !== expectedUserId
          ) {
            return;
          }

          if (!parsed.success) {
            enterUnrankedFallback();
            return;
          }

          isUnrankedLocalRunRef.current = false;
          signedSessionRef.current = parsed.data;
          signedSessionStatusRef.current = "ready";
          setSignedSessionStatus("ready");

          const serverPrompt = generatePrompt(
            parsed.data.difficulty,
            parsed.data.promptSeed,
          );
          const freshState = createTypingState(serverPrompt.text, "free_flow");
          typingStateRef.current = freshState;
          promptSeedRef.current = serverPrompt.seed;
          difficultyRef.current = parsed.data.difficulty;

          setDifficulty(parsed.data.difficulty);
          setPrompt(serverPrompt);
          setTypingState(freshState);
          setTickNowMs(null);
          setCompletedSprint(null);
        } catch {
          if (
            controller.signal.aborted ||
            gen !== sessionRequestGenRef.current ||
            userRef.current?.id !== expectedUserId
          ) {
            return;
          }
          enterUnrankedFallback();
        }
      })();
    },
    [abortSessionRequests, enterUnrankedFallback],
  );

  const userId = user?.id ?? null;

  // Request a server-issued signed sprint seed/token for authenticated users (zero fetch calls for guests).
  useEffect(() => {
    const prevUserId = prevUserIdRef.current;
    prevUserIdRef.current = userId;

    if (!userId) {
      abortSessionRequests();
      signedSessionRef.current = null;
      isUnrankedLocalRunRef.current = false;
      signedSessionStatusRef.current = "guest";
      setSignedSessionStatus("guest");
      setSettlement(undefined);
      return;
    }

    if (prevUserId !== null && prevUserId !== userId) {
      abortSessionRequests();
      signedSessionRef.current = null;
      setSettlement(undefined);
    }

    if (typingStateRef.current.status === "idle") {
      if (signedSessionRef.current === null) {
        requestSignedSession(difficultyRef.current);
      }
    } else if (signedSessionRef.current === null) {
      // Sprint was already started before auth resolved; keep it local/unranked.
      enterUnrankedFallback();
    }
  }, [userId, abortSessionRequests, enterUnrankedFallback, requestSignedSession]);

  // Proactively refresh stale (>23h) idle start tokens when the tab becomes visible again.
  useEffect(() => {
    if (!userId || typeof document === "undefined") {
      return;
    }
    function handleVisibilityChange() {
      if (
        !document.hidden &&
        typingStateRef.current.status === "idle" &&
        userRef.current !== null &&
        isStartTokenStale(signedSessionRef.current, Date.now())
      ) {
        requestSignedSession(difficultyRef.current);
      }
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [userId, requestSignedSession]);

  // Abort any in-flight settlement requests on unmount.
  useEffect(() => {
    return () => {
      sessionRequestGenRef.current += 1;
      startAbortRef.current?.abort();
      beginAbortRef.current?.abort();
      finishAbortRef.current?.abort();
    };
  }, []);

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
      abortSessionRequests();
      signedSessionRef.current = null;
      isUnrankedLocalRunRef.current = false;

      const freshState = createTypingState(nextPrompt.text, "free_flow");
      typingStateRef.current = freshState;
      difficultyRef.current = nextDifficulty;
      promptSeedRef.current = nextPrompt.seed;

      setDifficulty(nextDifficulty);
      setPrompt(nextPrompt);
      setTypingState(freshState);
      setTickNowMs(null);
      setCompletedSprint(null);
      setSettlement(undefined);

      if (userRef.current !== null) {
        requestSignedSession(nextDifficulty);
      } else {
        signedSessionStatusRef.current = "guest";
        setSignedSessionStatus("guest");
      }
    },
    [abortSessionRequests, clearActiveInterval, requestSignedSession],
  );

  const ensureSignedSessionReady = useCallback(
    (nowMs: number): boolean => {
      if (userRef.current === null) {
        return true;
      }
      if (
        isUnrankedLocalRunRef.current ||
        signedSessionStatusRef.current === "unranked_fallback"
      ) {
        return true;
      }
      const activeSession = signedSessionRef.current;
      if (
        !activeSession ||
        signedSessionStatusRef.current !== "ready" ||
        activeSession.difficulty !== difficultyRef.current ||
        activeSession.promptSeed !== promptSeedRef.current
      ) {
        return false;
      }
      if (
        typingStateRef.current.status === "idle" &&
        isStartTokenStale(activeSession, nowMs)
      ) {
        requestSignedSession(difficultyRef.current);
        return false;
      }
      return true;
    },
    [requestSignedSession],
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

  const handlePromptFocus = useCallback(() => {
    if (
      typingStateRef.current.status === "idle" &&
      userRef.current !== null &&
      isStartTokenStale(signedSessionRef.current, Date.now())
    ) {
      requestSignedSession(difficultyRef.current);
    }
  }, [requestSignedSession]);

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

      if (
        prev.status === "idle" &&
        userRef.current !== null &&
        !isUnrankedLocalRunRef.current
      ) {
        const activeSession = signedSessionRef.current;
        const activeDifficulty = difficultyRef.current;
        const activePromptSeed = promptSeedRef.current;
        if (
          activeSession &&
          activeSession.difficulty === activeDifficulty &&
          activeSession.promptSeed === activePromptSeed &&
          beginPromiseRef.current === null
        ) {
          const beginRunId = runIdRef.current;
          beginAbortRef.current?.abort();
          const beginController = new AbortController();
          beginAbortRef.current = beginController;
          const startToken = activeSession.token;

          beginPromiseRef.current = (async (): Promise<string | null> => {
            try {
              const response = await fetch("/api/singleplayer/begin", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ token: startToken }),
                signal: beginController.signal,
              });
              if (
                beginController.signal.aborted ||
                runIdRef.current !== beginRunId ||
                !response.ok
              ) {
                return null;
              }
              const json: unknown = await response.json();
              const parsed = SinglePlayerBeginResponseSchema.safeParse(json);
              if (
                beginController.signal.aborted ||
                runIdRef.current !== beginRunId ||
                !parsed.success
              ) {
                return null;
              }
              return parsed.data.beginToken;
            } catch {
              return null;
            }
          })();
        }
      }

      if (next.status === "finished") {
        clearActiveInterval();
        const activeDifficulty = difficultyRef.current;
        const activePromptSeed = promptSeedRef.current;
        const result = buildCompletedSprint(
          next,
          activeDifficulty,
          activePromptSeed,
        );
        setCompletedSprint(result);
        onComplete?.(result);

        if (userRef.current !== null) {
          if (isUnrankedLocalRunRef.current) {
            setSettlement({ status: "unranked" });
          } else {
            const activeSession = signedSessionRef.current;
            const pendingBeginPromise = beginPromiseRef.current;
            signedSessionRef.current = null;
            beginPromiseRef.current = null;

            if (
              !activeSession ||
              activeSession.difficulty !== activeDifficulty ||
              activeSession.promptSeed !== activePromptSeed ||
              !pendingBeginPromise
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
                  const beginToken = await pendingBeginPromise;
                  if (
                    runIdRef.current !== finishRunId ||
                    controller.signal.aborted
                  ) {
                    return;
                  }
                  if (!beginToken) {
                    setSettlement({ status: "error" });
                    return;
                  }

                  const response = await fetch("/api/singleplayer/finish", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      token: activeSession.token,
                      beginToken,
                      correctChars: next.correctChars,
                      totalTypedChars: next.totalTypedChars,
                      correctKeystrokes: next.correctKeystrokes,
                      totalKeystrokes: next.totalKeystrokes,
                      clientDurationMs: Math.round(result.elapsedMs),
                      telemetrySummary: result.telemetry,
                    }),
                    signal: controller.signal,
                  });

                  if (
                    runIdRef.current !== finishRunId ||
                    controller.signal.aborted
                  ) {
                    return;
                  }

                  if (!response.ok) {
                    setSettlement({ status: "error" });
                    return;
                  }

                  const json: unknown = await response.json();
                  const parsed = SinglePlayerFinishResponseSchema.safeParse(json);
                  if (
                    runIdRef.current !== finishRunId ||
                    controller.signal.aborted
                  ) {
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
      }
    },
    [clearActiveInterval, onComplete, visual.soundEnabled],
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

  const sessionStatusBanner =
    user !== null && signedSessionStatus === "loading" ? (
      <div
        role="status"
        aria-live="polite"
        data-testid="sprint-session-status"
        className="mb-4 flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/80 px-3 py-1.5 text-xs font-medium text-[var(--muted)]"
      >
        Preparing ranked sprint…
      </div>
    ) : user !== null && signedSessionStatus === "unranked_fallback" ? (
      <div
        role="status"
        aria-live="polite"
        data-testid="sprint-session-status"
        className="mb-4 flex items-center justify-center rounded-lg border border-[var(--error)]/30 bg-[var(--error)]/5 px-3 py-1.5 text-xs font-medium text-[var(--error)]"
      >
        Ranked session unavailable — this sprint is unranked (local only).
      </div>
    ) : null;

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
      data-session-status={signedSessionStatus}
      className={`mx-auto flex w-full flex-col gap-6 ${BOX_WIDTH_CLASS[activeLayout.typingBoxWidth]}`}
    >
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

      <div className="flex flex-col gap-5">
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
            <TypingPrompt
              prompt={prompt}
              typingState={typingState}
              caretStyle={visual.caretStyle}
              smoothCaret={visual.smoothCaret}
              ariaBusy={user !== null && signedSessionStatus === "loading"}
              pulseIdleCaret
              headerSlot={sessionStatusBanner}
              canAcceptInput={ensureSignedSessionReady}
              onKeystroke={commitKeystroke}
              onPasteBlocked={recordBlockedPasteAttempt}
              onInputFocus={handlePromptFocus}
            />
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
      </div>
    </div>
  );
}
