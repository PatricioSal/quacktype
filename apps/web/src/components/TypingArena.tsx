"use client";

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
  const [isFocused, setIsFocused] = useState<boolean>(true);

  const inputRef = useRef<HTMLInputElement | null>(null);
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

  const handlePaste = useCallback(
    (event: ClipboardEvent<HTMLInputElement>) => {
      event.preventDefault();
      event.stopPropagation();
      if (!ensureSignedSessionReady(Date.now())) {
        return;
      }
      recordBlockedPasteAttempt();
    },
    [ensureSignedSessionReady, recordBlockedPasteAttempt],
  );

  const handleDrop = useCallback(
    (event: DragEvent<HTMLInputElement>) => {
      event.preventDefault();
      event.stopPropagation();
      if (!ensureSignedSessionReady(Date.now())) {
        return;
      }
      recordBlockedPasteAttempt();
    },
    [ensureSignedSessionReady, recordBlockedPasteAttempt],
  );

  const handleContainerDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      if (event.target === inputRef.current) {
        return;
      }
      if (!ensureSignedSessionReady(Date.now())) {
        return;
      }
      recordBlockedPasteAttempt();
    },
    [ensureSignedSessionReady, recordBlockedPasteAttempt],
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

      const now = Date.now();
      if (!ensureSignedSessionReady(now)) {
        event.preventDefault();
        return;
      }

      event.preventDefault();
      commitKeystroke(event.key, now);
    },
    [commitKeystroke, ensureSignedSessionReady],
  );

  const handleInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      if (typingStateRef.current.status === "finished") {
        return;
      }

      const now = Date.now();
      if (!ensureSignedSessionReady(now)) {
        event.target.value = INPUT_SENTINEL;
        queueMicrotask(syncInputCaretToSentinelEnd);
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
    [
      commitKeystroke,
      ensureSignedSessionReady,
      recordBlockedPasteAttempt,
      syncInputCaretToSentinelEnd,
    ],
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
                  if (
                    typingStateRef.current.status === "idle" &&
                    userRef.current !== null &&
                    isStartTokenStale(signedSessionRef.current, Date.now())
                  ) {
                    requestSignedSession(difficultyRef.current);
                  }
                }}
                onBlur={() => setIsFocused(false)}
                aria-label="Typing sprint input"
                aria-busy={
                  user !== null && signedSessionStatus === "loading"
                    ? "true"
                    : undefined
                }
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                className="sr-only"
              />

              {user !== null && signedSessionStatus === "loading" ? (
                <div
                  role="status"
                  aria-live="polite"
                  data-testid="sprint-session-status"
                  className="mb-4 flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/80 px-3 py-1.5 text-xs font-medium text-[var(--muted)]"
                >
                  Preparing ranked sprint…
                </div>
              ) : user !== null &&
                signedSessionStatus === "unranked_fallback" ? (
                <div
                  role="status"
                  aria-live="polite"
                  data-testid="sprint-session-status"
                  className="mb-4 flex items-center justify-center rounded-lg border border-[var(--error)]/30 bg-[var(--error)]/5 px-3 py-1.5 text-xs font-medium text-[var(--error)]"
                >
                  Ranked session unavailable — this sprint is unranked (local
                  only).
                </div>
              ) : null}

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
      </div>
    </div>
  );
}
