"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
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
  RoomCodeSchema,
  ServerWsMessageSchema,
  WS_CLOSE_CODES,
  applyKeystroke,
  buildCompletedSprint,
  calculateMetrics,
  createTypingState,
  generatePrompt,
  normalizeRoomCode,
  recordPasteBlocked,
  type ClientWsMessage,
  type CompletedSprint,
  type Difficulty,
  type GeneratedPrompt,
  type LayoutConfig,
  type PacerBotSpeed,
  type RoomPlayerState,
  type RoomSnapshot,
  type TypingState,
} from "@typing-game/shared";
import { useAuthSession } from "../lib/auth-client";
import {
  RealtimeClientError,
  buildRoomWebSocketUrl,
  fetchRealtimeAuthToken,
  getRealtimeBaseUrl,
  requestQuickMatch,
} from "../lib/realtime-client";
import { playKeyClick } from "../lib/sound";
import { LiveHud } from "./LiveHud";
import { MultiplayerPodium } from "./MultiplayerPodium";
import { usePreferences } from "./PreferencesProvider";
import { RaceTrack, getRivalColor } from "./RaceTrack";
import { RoomLobbyPanel } from "./RoomLobbyPanel";

export interface MultiplayerRoomProps {
  roomCode: string;
  realtimeBaseUrl?: string | null;
  createWebSocket?: (url: string) => WebSocket;
}

interface FatalRoomError {
  code: string;
  message: string;
}

interface RaceFinishedPayload {
  matchId: string;
  isRanked: boolean;
  podiumEndsAt: number | null;
  results: RoomPlayerState[];
}

const BOX_WIDTH_CLASS: Record<LayoutConfig["typingBoxWidth"], string> = {
  narrow: "max-w-2xl",
  standard: "max-w-4xl",
  wide: "max-w-6xl",
};

const CONTROL_CHAR_RE = /[\x00-\x1F\x7F]/;
const INPUT_SENTINEL = "\u200B";
const SSR_PLACEHOLDER_GUEST_ID = "00000000-0000-4000-8000-000000000000";
const RECONNECT_BACKOFF_MS = [500, 1500, 3500] as const;
const PROGRESS_THROTTLE_MS = 250;
const MAX_PROGRESS_PER_SEC = 7;

const TERMINAL_ERROR_CODES = new Set<string>([
  "ROOM_FULL",
  "ROOM_NOT_FOUND",
  "ROOM_CLOSED",
  "UNAUTHORIZED",
  "RATE_LIMITED",
]);

function isHandledTypingKey(key: string): boolean {
  if (key === "Backspace" || key === " ") {
    return true;
  }
  return key.length === 1 && !CONTROL_CHAR_RE.test(key);
}

function mapCloseCodeToError(code: number, reason: string): FatalRoomError | null {
  switch (code) {
    case WS_CLOSE_CODES.UNAUTHORIZED:
      return {
        code: "UNAUTHORIZED",
        message: reason || "Authentication failed for this room.",
      };
    case WS_CLOSE_CODES.NOT_FOUND:
      return {
        code: "ROOM_NOT_FOUND",
        message: reason || "Room not found",
      };
    case WS_CLOSE_CODES.ROOM_FULL:
      return {
        code: "ROOM_FULL",
        message: "This room is full (4/4)",
      };
    case WS_CLOSE_CODES.ROOM_CLOSED:
      return {
        code: "ROOM_CLOSED",
        message: reason || "This room has been closed.",
      };
    case WS_CLOSE_CODES.RATE_LIMITED:
      return {
        code: "RATE_LIMITED",
        message: reason || "Disconnected due to message rate limit.",
      };
    default:
      return null;
  }
}

function computeCountdownSeconds(targetLocalMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((targetLocalMs - nowMs - 50) / 1000));
}

function buildWordStartOffsets(words: readonly string[]): number[] {
  const offsets: number[] = [];
  let cursor = 0;
  for (let i = 0; i < words.length; i += 1) {
    offsets.push(cursor);
    cursor += (words[i]?.length ?? 0) + 1;
  }
  return offsets;
}

/**
 * Live 4-player Strict Word Lock race room connected to the room Durable Object over WebSockets.
 */
export function MultiplayerRoom({
  roomCode,
  realtimeBaseUrl,
  createWebSocket,
}: MultiplayerRoomProps) {
  const router = useRouter();
  const { guest, visual, activeLayout } = usePreferences();
  const { user, isPending: isAuthPending } = useAuthSession();

  const normalizedCode = normalizeRoomCode(roomCode);
  const isCodeValid = RoomCodeSchema.safeParse(normalizedCode).success;
  const resolvedBaseUrl =
    realtimeBaseUrl === undefined
      ? getRealtimeBaseUrl()
      : realtimeBaseUrl?.trim() || null;
  const isGuestReady = guest.guestId !== SSR_PLACEHOLDER_GUEST_ID;
  const userId = user?.id ?? null;

  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [connectionState, setConnectionState] = useState<
    "connecting" | "connected" | "reconnecting" | "error"
  >(() =>
    !isCodeValid || resolvedBaseUrl === null ? "error" : "connecting",
  );
  const [fatalError, setFatalError] = useState<FatalRoomError | null>(() => {
    if (!isCodeValid) {
      return { code: "ROOM_NOT_FOUND", message: "Room not found" };
    }
    if (resolvedBaseUrl === null) {
      return {
        code: "OFFLINE",
        message:
          "Multiplayer realtime server is not configured. Configure NEXT_PUBLIC_REALTIME_URL or try Solo Arena.",
      };
    }
    return null;
  });
  const [actionError, setActionError] = useState<string | null>(null);
  const [countdownSeconds, setCountdownSeconds] = useState<number | null>(null);
  const [raceFinished, setRaceFinished] = useState<RaceFinishedPayload | null>(
    null,
  );
  const [prompt, setPrompt] = useState<GeneratedPrompt | null>(null);
  const [typingState, setTypingState] = useState<TypingState>(() =>
    createTypingState("", "strict_word_lock"),
  );
  const [completedSprint, setCompletedSprint] =
    useState<CompletedSprint | null>(null);
  const [tickNowMs, setTickNowMs] = useState<number | null>(null);
  const [isFocused, setIsFocused] = useState<boolean>(true);
  const [pacerDemoSpeed, setPacerDemoSpeed] = useState<PacerBotSpeed>(80);
  const [reconnectNonce, setReconnectNonce] = useState<number>(0);
  const [isFindingNewMatch, setIsFindingNewMatch] = useState<boolean>(false);
  const [findMatchError, setFindMatchError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const roomRef = useRef<RoomSnapshot | null>(room);
  roomRef.current = room;
  const promptRef = useRef<GeneratedPrompt | null>(prompt);
  promptRef.current = prompt;
  const typingStateRef = useRef<TypingState>(typingState);
  typingStateRef.current = typingState;
  const fatalErrorRef = useRef<FatalRoomError | null>(fatalError);
  fatalErrorRef.current = fatalError;
  const guestRef = useRef(guest);
  guestRef.current = guest;
  const userRef = useRef(user);
  userRef.current = user;

  const activeMatchIdRef = useRef<string | null>(null);
  const localRaceStartMsRef = useRef<number | null>(null);
  const progressSentTimestampsRef = useRef<number[]>([]);
  const countdownTargetLocalMsRef = useRef<number | null>(null);
  const reconnectAttemptsRef = useRef<number>(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef<boolean>(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const sendWsMessage = useCallback((message: ClientWsMessage): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== 1) {
      return false;
    }
    try {
      ws.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }, []);

  const ensurePromptForRound = useCallback(
    (
      matchId: string | null,
      difficulty: Difficulty,
      promptSeed: number | null,
    ) => {
      if (promptSeed === null) {
        activeMatchIdRef.current = null;
        promptRef.current = null;
        const blank = createTypingState("", "strict_word_lock");
        typingStateRef.current = blank;
        setPrompt(null);
        setTypingState(blank);
        return;
      }

      const existingPrompt = promptRef.current;
      const sameRound =
        existingPrompt !== null &&
        existingPrompt.seed === promptSeed &&
        existingPrompt.difficulty === difficulty &&
        activeMatchIdRef.current === matchId;

      if (sameRound) {
        return;
      }

      const nextPrompt = generatePrompt(difficulty, promptSeed);
      const freshState = createTypingState(nextPrompt.text, "strict_word_lock");
      activeMatchIdRef.current = matchId;
      promptRef.current = nextPrompt;
      typingStateRef.current = freshState;
      setPrompt(nextPrompt);
      setTypingState(freshState);
      setCompletedSprint(null);
    },
    [],
  );

  const resetRoundClientState = useCallback(() => {
    activeMatchIdRef.current = null;
    localRaceStartMsRef.current = null;
    progressSentTimestampsRef.current = [];
    countdownTargetLocalMsRef.current = null;
    promptRef.current = null;
    const blank = createTypingState("", "strict_word_lock");
    typingStateRef.current = blank;
    setPrompt(null);
    setTypingState(blank);
    setCompletedSprint(null);
    setRaceFinished(null);
    setCountdownSeconds(null);
    setTickNowMs(null);
  }, []);

  const handleServerMessage = useCallback(
    (rawData: unknown) => {
      let json: unknown;
      try {
        json = JSON.parse(typeof rawData === "string" ? rawData : String(rawData));
      } catch {
        return;
      }

      const parsed = ServerWsMessageSchema.safeParse(json);
      if (!parsed.success) {
        return;
      }

      const msg = parsed.data;
      switch (msg.type) {
        case "room_snapshot": {
          const snapshot = msg.room;
          reconnectAttemptsRef.current = 0;
          roomRef.current = snapshot;
          setRoom(snapshot);
          setConnectionState("connected");
          setActionError(null);

          if (snapshot.status === "waiting") {
            resetRoundClientState();
          } else if (snapshot.status === "countdown") {
            setRaceFinished(null);
            if (
              countdownTargetLocalMsRef.current === null &&
              snapshot.countdownEndsAt !== null
            ) {
              const approxSec = Math.max(
                0,
                Math.ceil((snapshot.countdownEndsAt - Date.now()) / 1000),
              );
              countdownTargetLocalMsRef.current = Date.now() + approxSec * 1000;
              setCountdownSeconds(approxSec);
            }
            ensurePromptForRound(
              snapshot.matchId,
              snapshot.difficulty,
              snapshot.promptSeed,
            );
          } else if (snapshot.status === "racing") {
            setRaceFinished(null);
            countdownTargetLocalMsRef.current = null;
            setCountdownSeconds(null);
            if (localRaceStartMsRef.current === null) {
              localRaceStartMsRef.current = Date.now();
              setTickNowMs(Date.now());
            }
            ensurePromptForRound(
              snapshot.matchId,
              snapshot.difficulty,
              snapshot.promptSeed,
            );
          } else if (snapshot.status === "finished") {
            countdownTargetLocalMsRef.current = null;
            setCountdownSeconds(null);
            setRaceFinished((prev) =>
              prev && prev.matchId === snapshot.matchId
                ? {
                    ...prev,
                    isRanked: snapshot.isRanked,
                    podiumEndsAt: snapshot.podiumEndsAt,
                  }
                : {
                    matchId: snapshot.matchId ?? "match",
                    isRanked: snapshot.isRanked,
                    podiumEndsAt: snapshot.podiumEndsAt,
                    results: snapshot.players.filter(
                      (p) => p.role === "racer" || p.role === "bot",
                    ),
                  },
            );
          }
          return;
        }

        case "player_progress": {
          setRoom((prev) => {
            if (!prev) {
              return prev;
            }
            return {
              ...prev,
              players: prev.players.map((p) =>
                p.playerId === msg.playerId
                  ? {
                      ...p,
                      completedWords: msg.completedWords,
                      charIndex: msg.charIndex,
                      wpmTenths: msg.wpmTenths,
                      accuracyBps: msg.accuracyBps,
                    }
                  : p,
              ),
            };
          });
          return;
        }

        case "countdown": {
          const now = Date.now();
          countdownTargetLocalMsRef.current = now + msg.secondsRemaining * 1000;
          setCountdownSeconds(msg.secondsRemaining);
          setRaceFinished(null);
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  status: "countdown",
                  countdownEndsAt: msg.endsAt,
                }
              : prev,
          );
          return;
        }

        case "race_started": {
          const now = Date.now();
          countdownTargetLocalMsRef.current = null;
          setCountdownSeconds(null);
          setRaceFinished(null);
          if (activeMatchIdRef.current !== msg.matchId) {
            localRaceStartMsRef.current = now;
            progressSentTimestampsRef.current = [];
            setTickNowMs(now);
          } else if (localRaceStartMsRef.current === null) {
            localRaceStartMsRef.current = now;
            setTickNowMs(now);
          }
          ensurePromptForRound(msg.matchId, msg.difficulty, msg.promptSeed);
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  status: "racing",
                  matchId: msg.matchId,
                  difficulty: msg.difficulty,
                  promptSeed: msg.promptSeed,
                  raceStartedAt: msg.startedAt,
                  countdownEndsAt: null,
                }
              : prev,
          );
          return;
        }

        case "player_finished": {
          setRoom((prev) => {
            if (!prev) {
              return prev;
            }
            return {
              ...prev,
              players: prev.players.map((p) =>
                p.playerId === msg.playerId
                  ? {
                      ...p,
                      status: msg.status,
                      placement: msg.placement,
                      wpmTenths: msg.wpmTenths,
                      grossWpmTenths: msg.grossWpmTenths,
                      accuracyBps: msg.accuracyBps,
                      durationMs: msg.durationMs,
                      completedWords:
                        msg.status === "finished"
                          ? prev.totalWords || p.completedWords
                          : p.completedWords,
                      charIndex:
                        msg.status === "finished" && promptRef.current
                          ? promptRef.current.text.length
                          : p.charIndex,
                    }
                  : p,
              ),
            };
          });
          return;
        }

        case "race_finished": {
          countdownTargetLocalMsRef.current = null;
          setCountdownSeconds(null);
          setRaceFinished({
            matchId: msg.matchId,
            isRanked: msg.isRanked,
            podiumEndsAt: msg.podiumEndsAt,
            results: msg.results,
          });
          setRoom((prev) => {
            if (!prev) {
              return prev;
            }
            const resultsById = new Map(
              msg.results.map((r) => [r.playerId, r] as const),
            );
            return {
              ...prev,
              status: "finished",
              matchId: msg.matchId,
              isRanked: msg.isRanked,
              podiumEndsAt: msg.podiumEndsAt,
              players: prev.players.map((p) => resultsById.get(p.playerId) ?? p),
            };
          });
          return;
        }

        case "room_closed": {
          const err: FatalRoomError = {
            code: "ROOM_CLOSED",
            message: msg.reason,
          };
          fatalErrorRef.current = err;
          setFatalError(err);
          setConnectionState("error");
          return;
        }

        case "error": {
          if (TERMINAL_ERROR_CODES.has(msg.code)) {
            const normalizedMessage =
              msg.code === "ROOM_FULL"
                ? "This room is full (4/4)"
                : msg.message;
            const err: FatalRoomError = {
              code: msg.code,
              message: normalizedMessage,
            };
            fatalErrorRef.current = err;
            setFatalError(err);
            setConnectionState("error");
          } else {
            setActionError(msg.message);
          }
          return;
        }

        case "pong":
          return;
      }
    },
    [ensurePromptForRound, resetRoundClientState],
  );

  // Reset room and round state when navigating to a different room code or changing auth identity.
  useEffect(() => {
    reconnectAttemptsRef.current = 0;
    setRoom(null);
    resetRoundClientState();
    setActionError(null);
    setFindMatchError(null);
    setIsFindingNewMatch(false);
  }, [normalizedCode, resolvedBaseUrl, userId, resetRoundClientState]);

  // Connect WebSocket once auth & guest identity are ready.
  useEffect(() => {
    if (!isCodeValid) {
      setFatalError({ code: "ROOM_NOT_FOUND", message: "Room not found" });
      setConnectionState("error");
      return;
    }

    if (resolvedBaseUrl === null) {
      setFatalError({
        code: "OFFLINE",
        message:
          "Multiplayer realtime server is not configured. Configure NEXT_PUBLIC_REALTIME_URL or try Solo Arena.",
      });
      setConnectionState("error");
      return;
    }

    if (isAuthPending || !isGuestReady) {
      return;
    }

    let cancelled = false;
    let activeSocket: WebSocket | null = null;
    const baseUrl = resolvedBaseUrl;

    setFatalError(null);
    fatalErrorRef.current = null;
    setConnectionState(
      reconnectAttemptsRef.current > 0 ? "reconnecting" : "connecting",
    );

    const openSocket = async () => {
      let helloMessage: ClientWsMessage;
      if (userRef.current !== null) {
        try {
          const tokenResult = await fetchRealtimeAuthToken();
          if (cancelled) {
            return;
          }
          helloMessage = tokenResult
            ? { type: "hello", token: tokenResult.token }
            : {
                type: "hello",
                guestId: guestRef.current.guestId,
                displayName: guestRef.current.displayName,
              };
        } catch (err: unknown) {
          if (cancelled) {
            return;
          }
          const message =
            err instanceof RealtimeClientError
              ? err.message
              : "Could not authenticate realtime session.";
          const fatal: FatalRoomError = { code: "UNAUTHORIZED", message };
          fatalErrorRef.current = fatal;
          setFatalError(fatal);
          setConnectionState("error");
          return;
        }
      } else {
        helloMessage = {
          type: "hello",
          guestId: guestRef.current.guestId,
          displayName: guestRef.current.displayName,
        };
      }

      if (cancelled) {
        return;
      }

      const wsUrl = buildRoomWebSocketUrl(baseUrl, normalizedCode);
      const ws = createWebSocket
        ? createWebSocket(wsUrl)
        : new WebSocket(wsUrl);
      activeSocket = ws;
      wsRef.current = ws;

      const onOpen = () => {
        if (cancelled) {
          return;
        }
        setConnectionState("connected");
        setActionError(null);
        try {
          ws.send(JSON.stringify(helloMessage));
        } catch {
          // Ignore send errors if socket closed immediately.
        }
      };

      const onMessage = (event: Event) => {
        if (cancelled) {
          return;
        }
        const msgEvent = event as MessageEvent;
        handleServerMessage(msgEvent.data);
      };

      const onClose = (event: Event) => {
        if (cancelled) {
          return;
        }
        if (wsRef.current === ws) {
          wsRef.current = null;
        }

        if (fatalErrorRef.current !== null) {
          return;
        }

        const closeEvent = event as CloseEvent;
        const mappedError = mapCloseCodeToError(
          closeEvent.code,
          closeEvent.reason,
        );
        if (mappedError) {
          fatalErrorRef.current = mappedError;
          setFatalError(mappedError);
          setConnectionState("error");
          return;
        }

        if (
          closeEvent.code === 1000 &&
          /superseded/i.test(closeEvent.reason ?? "")
        ) {
          const supersededErr: FatalRoomError = {
            code: "SUPERSEDED",
            message: "Connected from a newer session tab.",
          };
          fatalErrorRef.current = supersededErr;
          setFatalError(supersededErr);
          setConnectionState("error");
          return;
        }

        const attempt = reconnectAttemptsRef.current;
        if (attempt < RECONNECT_BACKOFF_MS.length) {
          const delayMs = RECONNECT_BACKOFF_MS[attempt]!;
          reconnectAttemptsRef.current = attempt + 1;
          setConnectionState("reconnecting");
          if (reconnectTimerRef.current !== null) {
            clearTimeout(reconnectTimerRef.current);
          }
          reconnectTimerRef.current = setTimeout(() => {
            if (!cancelled && isMountedRef.current) {
              setReconnectNonce((n) => n + 1);
            }
          }, delayMs);
        } else {
          const lostErr: FatalRoomError = {
            code: "CONNECTION_LOST",
            message: "Lost connection to the race room.",
          };
          fatalErrorRef.current = lostErr;
          setFatalError(lostErr);
          setConnectionState("error");
        }
      };

      ws.addEventListener("open", onOpen);
      ws.addEventListener("message", onMessage);
      ws.addEventListener("close", onClose);
    };

    void openSocket();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current !== null) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (activeSocket) {
        try {
          activeSocket.close(1000, "Leaving room");
        } catch {
          // Ignore close errors.
        }
        if (wsRef.current === activeSocket) {
          wsRef.current = null;
        }
      }
    };
  }, [
    createWebSocket,
    handleServerMessage,
    isAuthPending,
    isCodeValid,
    isGuestReady,
    normalizedCode,
    reconnectNonce,
    resolvedBaseUrl,
    userId,
  ]);

  // Countdown tick timer (1000ms) while in countdown status.
  useEffect(() => {
    if (room?.status !== "countdown" || countdownTargetLocalMsRef.current === null) {
      return;
    }

    const timer = setInterval(() => {
      if (countdownTargetLocalMsRef.current === null) {
        return;
      }
      setCountdownSeconds(
        computeCountdownSeconds(countdownTargetLocalMsRef.current, Date.now()),
      );
    }, 1000);

    return () => {
      clearInterval(timer);
    };
  }, [room?.status]);

  // 1-second live HUD ticker while racing.
  useEffect(() => {
    if (room?.status !== "racing" || typingState.status === "finished") {
      return;
    }

    const timer = setInterval(() => {
      setTickNowMs(Date.now());
    }, 1000);

    return () => {
      clearInterval(timer);
    };
  }, [room?.status, typingState.status]);

  const selfPlayer = useMemo(() => {
    if (!room?.selfPlayerId) {
      return null;
    }
    return room.players.find((p) => p.playerId === room.selfPlayerId) ?? null;
  }, [room]);

  const canType =
    room?.status === "racing" &&
    prompt !== null &&
    selfPlayer?.role === "racer" &&
    selfPlayer?.status === "connected" &&
    typingState.status !== "finished";

  const canTypeRef = useRef<boolean>(canType);
  canTypeRef.current = canType;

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
    if (!canTypeRef.current) {
      return;
    }
    inputRef.current?.focus({ preventScroll: true });
    syncInputCaretToSentinelEnd();
  }, [syncInputCaretToSentinelEnd]);

  // Focus input immediately when racing begins and prompt is mounted.
  useEffect(() => {
    if (canType) {
      focusTypingInput();
    }
  }, [canType, prompt, focusTypingInput]);

  const recordBlockedPasteAttempt = useCallback(() => {
    if (!canTypeRef.current) {
      return;
    }
    const next = recordPasteBlocked(typingStateRef.current);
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

  const wordStartOffsets = useMemo(
    () => (prompt ? buildWordStartOffsets(prompt.words) : []),
    [prompt],
  );

  const commitKeystroke = useCallback(
    (key: string, now: number) => {
      if (!canTypeRef.current) {
        return;
      }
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

      const activeRoom = roomRef.current;
      const activePrompt = promptRef.current;
      if (!activeRoom || !activePrompt) {
        return;
      }

      if (next.status === "finished") {
        const completed = buildCompletedSprint(
          next,
          activeRoom.difficulty,
          activePrompt.seed,
        );
        setCompletedSprint(completed);

        sendWsMessage({
          type: "finish",
          correctChars: next.correctChars,
          totalTypedChars: next.totalTypedChars,
          correctKeystrokes: next.correctKeystrokes,
          totalKeystrokes: next.totalKeystrokes,
          completedWords: next.words.length,
          telemetrySummary: completed.telemetry,
        });
        return;
      }

      const recent = progressSentTimestampsRef.current.filter(
        (ts) => now - ts < 1000,
      );
      progressSentTimestampsRef.current = recent;

      const wordCompleted = next.currentWordIndex > prev.currentWordIndex;
      const lastSent = recent[recent.length - 1] ?? null;
      const raceOrigin = localRaceStartMsRef.current ?? next.startedAtMs ?? now;
      const timerTrigger =
        lastSent === null
          ? now - raceOrigin >= PROGRESS_THROTTLE_MS
          : now - lastSent >= PROGRESS_THROTTLE_MS;

      if (
        recent.length < MAX_PROGRESS_PER_SEC &&
        (wordCompleted || timerTrigger)
      ) {
        const currentWordStart = wordStartOffsets[next.currentWordIndex] ?? 0;
        const currentWordLen =
          next.words[next.currentWordIndex]?.length ?? 0;
        const charIndex = Math.min(
          activePrompt.text.length,
          currentWordStart + Math.min(next.currentInput.length, currentWordLen),
        );
        const elapsedMs = Math.max(0, now - raceOrigin);
        const computed = calculateMetrics({
          correctChars: next.correctChars,
          totalTypedChars: next.totalTypedChars,
          correctKeystrokes: next.correctKeystrokes,
          totalKeystrokes: next.totalKeystrokes,
          elapsedMs,
        });

        const sent = sendWsMessage({
          type: "progress",
          completedWords: next.currentWordIndex,
          charIndex,
          wpmTenths: elapsedMs < PROGRESS_THROTTLE_MS ? 0 : computed.wpmTenths,
          grossWpmTenths:
            elapsedMs < PROGRESS_THROTTLE_MS ? 0 : computed.grossWpmTenths,
          accuracyBps: computed.accuracyBps,
        });
        if (sent) {
          progressSentTimestampsRef.current = [...recent, now];
        }
      }
    },
    [sendWsMessage, visual.soundEnabled, wordStartOffsets],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Tab") {
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (!isHandledTypingKey(event.key)) {
        return;
      }
      if (!canTypeRef.current) {
        return;
      }

      event.preventDefault();
      commitKeystroke(event.key, Date.now());
    },
    [commitKeystroke],
  );

  const handleInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      if (!canTypeRef.current) {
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
        wpmTenths: completedSprint.metrics.wpmTenths,
        accuracyPercent: completedSprint.metrics.accuracyBps / 100,
        accuracyBps: completedSprint.metrics.accuracyBps,
        progressPercent: 100,
        elapsedSec: Math.floor(completedSprint.elapsedMs / 1000),
        charIndex: prompt?.text.length ?? 0,
      };
    }

    const raceStartMs = localRaceStartMsRef.current ?? typingState.startedAtMs;
    if (raceStartMs === null) {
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
      typingState.keystrokeTimestampsMs[
        typingState.keystrokeTimestampsMs.length - 1
      ] ?? raceStartMs;
    const effectiveNowMs = Math.max(tickNowMs ?? raceStartMs, lastKeystrokeMs);
    const elapsedMs = Math.max(0, effectiveNowMs - raceStartMs);
    const elapsedSec = Math.floor(elapsedMs / 1000);

    const computed = calculateMetrics({
      correctChars: typingState.correctChars,
      totalTypedChars: typingState.totalTypedChars,
      correctKeystrokes: typingState.correctKeystrokes,
      totalKeystrokes: typingState.totalKeystrokes,
      elapsedMs,
    });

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

    const currentWordStart =
      wordStartOffsets[typingState.currentWordIndex] ?? 0;
    const currentWordLen =
      typingState.words[typingState.currentWordIndex]?.length ?? 0;
    const charIndex = Math.min(
      prompt?.text.length ?? 0,
      currentWordStart +
        Math.min(typingState.currentInput.length, currentWordLen),
    );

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
  }, [completedSprint, prompt, tickNowMs, typingState, wordStartOffsets]);

  // Overlay live local racer telemetry onto selfPlayer so RaceTrack shows smooth local updates
  // (the server excludes the sender socket when broadcasting player_progress).
  const trackPlayers = useMemo(() => {
    if (!room) {
      return [];
    }
    if (
      room.status !== "racing" ||
      !selfPlayer ||
      selfPlayer.role !== "racer" ||
      selfPlayer.status !== "connected"
    ) {
      return room.players;
    }

    return room.players.map((p) =>
      p.playerId === selfPlayer.playerId
        ? {
            ...p,
            completedWords: typingState.currentWordIndex,
            charIndex: liveStats.charIndex,
            wpmTenths: liveStats.wpmTenths,
            accuracyBps: liveStats.accuracyBps,
          }
        : p,
    );
  }, [liveStats, room, selfPlayer, typingState.currentWordIndex]);

  const handleFindNewMatch = useCallback(async () => {
    if (!resolvedBaseUrl || isFindingNewMatch) {
      if (!resolvedBaseUrl) {
        router.push("/multiplayer");
      }
      return;
    }

    setIsFindingNewMatch(true);
    setFindMatchError(null);
    try {
      const res = await requestQuickMatch(
        resolvedBaseUrl,
        roomRef.current?.difficulty ?? "easy",
      );
      if (!isMountedRef.current) {
        return;
      }
      router.push(`/room/${res.roomCode}`);
    } catch (error: unknown) {
      if (!isMountedRef.current) {
        return;
      }
      setFindMatchError(
        error instanceof RealtimeClientError
          ? error.message
          : "Unable to find a new match right now.",
      );
    } finally {
      if (isMountedRef.current) {
        setIsFindingNewMatch(false);
      }
    }
  }, [isFindingNewMatch, resolvedBaseUrl, router]);

  const showRaceTrack =
    room !== null &&
    (room.status === "countdown" || room.status === "racing") &&
    (activeLayout.raceTrackPosition === "top" ||
      activeLayout.raceTrackPosition === "right");
  const isRightTrack =
    showRaceTrack && activeLayout.raceTrackPosition === "right";
  const showInlineCursors =
    activeLayout.raceTrackPosition === "inline-only" ||
    activeLayout.rivalDisplay === "inline-cursors" ||
    activeLayout.rivalDisplay === "both";

  const activeRivals = useMemo(() => {
    if (!room || !showInlineCursors) {
      return [];
    }
    return room.players.filter(
      (p) =>
        p.role !== "spectator" &&
        p.playerId !== room.selfPlayerId &&
        p.status !== "dnf",
    );
  }, [room, showInlineCursors]);

  const caretTransitionClass = visual.smoothCaret
    ? "transition-all duration-100 ease-out"
    : "";

  if (fatalError) {
    return (
      <div
        data-testid="multiplayer-arena"
        data-room-status={room?.status ?? "error"}
        data-difficulty={room?.difficulty ?? "easy"}
        data-paste-blocked-count={typingState.pasteBlockedCount}
        className={`mx-auto flex w-full flex-col gap-5 ${BOX_WIDTH_CLASS[activeLayout.typingBoxWidth]}`}
      >
        <section
          role="alert"
          data-error-code={fatalError.code}
          className="flex flex-col gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8"
        >
          <div className="space-y-1.5">
            <span className="font-mono text-xs uppercase tracking-wider text-[var(--error)]">
              {fatalError.code}
            </span>
            <h2 className="text-lg font-semibold text-[var(--text)]">
              {fatalError.message}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {fatalError.code === "ROOM_CLOSED" && resolvedBaseUrl ? (
              <button
                type="button"
                disabled={isFindingNewMatch}
                onClick={() => void handleFindNewMatch()}
                className="inline-flex items-center rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {isFindingNewMatch ? "Finding Match…" : "Find New Match"}
              </button>
            ) : null}

            <Link
              href="/multiplayer"
              className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Back to Lobby
            </Link>

            <Link
              href="/"
              className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-xs font-medium text-[var(--muted)] transition-colors hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Solo Arena
            </Link>
          </div>

          {findMatchError ? (
            <p className="text-xs text-[var(--error)]">{findMatchError}</p>
          ) : null}
        </section>
      </div>
    );
  }

  return (
    <div
      data-testid="multiplayer-arena"
      data-room-status={room?.status ?? connectionState}
      data-difficulty={room?.difficulty ?? "easy"}
      data-box-width={activeLayout.typingBoxWidth}
      data-caret-style={visual.caretStyle}
      data-smooth-caret={String(visual.smoothCaret)}
      data-paste-blocked-count={typingState.pasteBlockedCount}
      className={`mx-auto flex w-full flex-col gap-5 ${BOX_WIDTH_CLASS[activeLayout.typingBoxWidth]}`}
    >
      {connectionState === "reconnecting" ? (
        <div
          role="status"
          className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-4 py-2 text-xs font-medium text-[var(--accent)]"
        >
          Reconnecting...
        </div>
      ) : null}

      {actionError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-[var(--error)]/40 bg-[var(--error)]/10 px-4 py-2 text-xs text-[var(--error)]"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="font-medium underline-offset-2 hover:underline"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {!room ? (
        <div
          role="status"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center text-sm text-[var(--muted)]"
        >
          Connecting to room{" "}
          <span className="font-mono font-semibold text-[var(--text)]">
            {normalizedCode}
          </span>
          …
        </div>
      ) : room.status === "waiting" ? (
        <RoomLobbyPanel
          room={room}
          selfPlayer={selfPlayer}
          pacerDemoSpeed={pacerDemoSpeed}
          onChangePacerDemoSpeed={setPacerDemoSpeed}
          onSetDifficulty={(difficulty) =>
            sendWsMessage({ type: "set_difficulty", difficulty })
          }
          onConfigurePacerBot={(enabled, targetWpm) =>
            sendWsMessage({ type: "configure_pacer_bot", enabled, targetWpm })
          }
          onStartMatch={() => sendWsMessage({ type: "start_match" })}
          onStartPacerMatch={(targetWpm) =>
            sendWsMessage({ type: "start_pacer_match", targetWpm })
          }
        />
      ) : room.status === "finished" && raceFinished ? (
        <MultiplayerPodium
          room={room}
          results={raceFinished.results}
          isRanked={raceFinished.isRanked}
          podiumEndsAt={raceFinished.podiumEndsAt}
          selfPlayer={selfPlayer}
          completedSprint={completedSprint}
          sparklinePosition={activeLayout.sparklinePosition}
          isGuestUser={selfPlayer ? selfPlayer.isGuest : user === null}
          onRematch={() => sendWsMessage({ type: "rematch" })}
          onFindNewMatch={() => void handleFindNewMatch()}
          isFindingNewMatch={isFindingNewMatch}
          findMatchError={findMatchError}
        />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold tracking-wider text-[var(--text)]">
                {room.roomCode}
              </span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{room.difficulty}</span>
              <span aria-hidden="true">·</span>
              <span>Strict Word Lock</span>
            </div>

            {selfPlayer?.role === "spectator" ? (
              <span className="rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2.5 py-0.5 font-medium text-[var(--accent)]">
                Spectating
              </span>
            ) : null}
          </div>

          {room.status === "countdown" ? (
            <div
              role="status"
              data-testid="race-countdown"
              className="flex items-center justify-between gap-4 rounded-xl border border-[var(--accent)]/40 bg-[var(--surface)] px-5 py-4"
            >
              <span className="text-sm font-medium text-[var(--text)]">
                Get ready — race begins in
              </span>
              <span className="font-mono text-3xl font-bold tabular-nums text-[var(--accent)]">
                {countdownSeconds ?? 3}
              </span>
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

          {showRaceTrack && !isRightTrack ? (
            <RaceTrack
              players={trackPlayers}
              selfPlayerId={room.selfPlayerId}
              totalWords={prompt?.words.length ?? room.totalWords}
              promptLength={prompt?.text.length}
              position="top"
            />
          ) : null}

          <div
            className={
              isRightTrack
                ? "grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]"
                : "flex flex-col gap-4"
            }
          >
            <div className="flex flex-col gap-4">
              {typingState.status === "finished" ? (
                <div
                  role="status"
                  className="flex flex-col gap-2 rounded-xl border border-[var(--accent)]/35 bg-[var(--surface)] p-6 text-center"
                >
                  <p className="text-base font-semibold text-[var(--text)]">
                    Sprint finished
                    {selfPlayer?.placement ? ` · #${selfPlayer.placement}` : ""}
                  </p>
                  <p className="text-xs text-[var(--muted)]">
                    {(liveStats.wpm).toFixed(1)} WPM ·{" "}
                    {liveStats.accuracyPercent.toFixed(1)}% accuracy · Waiting
                    for remaining racers…
                  </p>
                </div>
              ) : (
                <div
                  onClick={focusTypingInput}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleContainerDrop}
                  className={`relative cursor-text select-none rounded-xl border bg-[var(--surface)] p-6 transition-colors sm:p-8 ${
                    isFocused && canType
                      ? "border-[var(--accent)]/40"
                      : "border-[var(--border)]"
                  }`}
                >
                  <input
                    ref={inputRef}
                    type="text"
                    value={INPUT_SENTINEL}
                    disabled={!canType}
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

                  {prompt ? (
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
                        const isCompleted =
                          wordIndex < typingState.currentWordIndex;
                        const isActive =
                          wordIndex === typingState.currentWordIndex;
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

                        const wordStart = wordStartOffsets[wordIndex] ?? 0;
                        const wordRivals = activeRivals.filter((rival) => {
                          if (rival.completedWords === wordIndex) {
                            return true;
                          }
                          return (
                            wordIndex === typingState.words.length - 1 &&
                            rival.completedWords >= typingState.words.length
                          );
                        });

                        const caretAtWordEnd =
                          canType &&
                          isActive &&
                          typed.length >= targetWord.length;

                        return (
                          <span
                            key={`${prompt.seed}-${wordIndex}`}
                            data-word-index={wordIndex}
                            data-word-state={wordState}
                            className="relative inline-flex items-baseline"
                          >
                            {Array.from(targetWord).map(
                              (expectedChar, charIndex) => {
                                let charState:
                                  | "pending"
                                  | "correct"
                                  | "error" = "pending";
                                if (charIndex < typed.length) {
                                  charState =
                                    typed[charIndex] === expectedChar
                                      ? "correct"
                                      : "error";
                                } else if (isCompleted) {
                                  charState = "error";
                                }

                                const isCaretTarget =
                                  canType &&
                                  isActive &&
                                  charIndex === typed.length;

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
                                  isCaretTarget &&
                                  visual.caretStyle === "underline"
                                    ? `border-b-2 border-[var(--caret)] ${caretTransitionClass}`
                                    : "";

                                const charRivals = wordRivals.filter(
                                  (rival) => {
                                    const localOffset = Math.max(
                                      0,
                                      Math.min(
                                        targetWord.length - 1,
                                        rival.charIndex - wordStart,
                                      ),
                                    );
                                    return localOffset === charIndex;
                                  },
                                );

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
                                    {isCaretTarget &&
                                    visual.caretStyle === "bar" ? (
                                      <span
                                        aria-hidden="true"
                                        className={`pointer-events-none absolute -left-[1px] top-[0.15em] bottom-[0.15em] w-[2px] rounded-full bg-[var(--caret)] ${caretTransitionClass}`}
                                      />
                                    ) : null}
                                    {charRivals.map((rival) => (
                                      <span
                                        key={rival.playerId}
                                        aria-hidden="true"
                                        data-rival-cursor={rival.playerId}
                                        data-rival-name={rival.displayName}
                                        title={`${rival.displayName} (${(
                                          rival.wpmTenths / 10
                                        ).toFixed(0)} WPM)`}
                                        className="pointer-events-none absolute -left-[1px] -top-[0.1em] bottom-[0.1em] w-[2px] rounded-full opacity-80"
                                        style={{
                                          backgroundColor: getRivalColor(
                                            room.players,
                                            rival.playerId,
                                            room.selfPlayerId,
                                          ),
                                        }}
                                      />
                                    ))}
                                    {expectedChar}
                                  </span>
                                );
                              },
                            )}

                            {extraChars.length > 0
                              ? Array.from(extraChars).map(
                                  (extraChar, extraIdx) => (
                                    <span
                                      key={`extra-${extraIdx}`}
                                      data-char-index={
                                        targetWord.length + extraIdx
                                      }
                                      data-char-state="extra"
                                      className="inline-block text-[var(--error)] opacity-80"
                                    >
                                      {extraChar}
                                    </span>
                                  ),
                                )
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
                  ) : (
                    <p className="text-sm text-[var(--muted)]">
                      Preparing sprint passage…
                    </p>
                  )}

                  {prompt?.attribution ? (
                    <p className="mt-5 text-right text-xs italic text-[var(--muted)]">
                      — {prompt.attribution}
                    </p>
                  ) : null}

                  {canType && !isFocused ? (
                    <div className="mt-4 flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/80 px-3 py-1.5 text-xs text-[var(--muted)]">
                      Click the prompt to resume typing
                    </div>
                  ) : null}
                </div>
              )}

              {typingState.pasteBlockedCount > 0 ? (
                <div className="flex justify-end">
                  <span
                    role="status"
                    className="text-xs font-medium text-[var(--error)]"
                  >
                    Paste disabled for fair play
                  </span>
                </div>
              ) : null}
            </div>

            {isRightTrack ? (
              <RaceTrack
                players={trackPlayers}
                selfPlayerId={room.selfPlayerId}
                totalWords={prompt?.words.length ?? room.totalWords}
                promptLength={prompt?.text.length}
                position="right"
              />
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
