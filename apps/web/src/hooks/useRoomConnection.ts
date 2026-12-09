"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  RoomCodeSchema,
  ServerWsMessageSchema,
  WS_CLOSE_CODES,
  normalizeRoomCode,
  type ClientWsMessage,
  type Difficulty,
  type DuckCosmetics,
  type GuestIdentity,
  type RoomPlayerState,
  type RoomSnapshot,
} from "@typing-game/shared";
import {
  RealtimeClientError,
  buildRoomWebSocketUrl,
  fetchRealtimeAuthToken,
  getRealtimeBaseUrl,
} from "../lib/realtime-client";

export interface FatalRoomError {
  code: string;
  message: string;
}

export interface RaceFinishedPayload {
  matchId: string;
  isRanked: boolean;
  podiumEndsAt: number | null;
  results: RoomPlayerState[];
}

export type RoomConnectionState =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "error";

export interface UseRoomConnectionDeps {
  guest: GuestIdentity;
  duck?: DuckCosmetics;
  userId: string | null;
  isAuthPending: boolean;
  realtimeBaseUrl?: string | null;
  createWebSocket?: (url: string) => WebSocket;
  fetchAuthToken?: typeof fetchRealtimeAuthToken;
  getPromptLength?: () => number | null;
  onResetRound?: () => void;
  onSyncRoundPrompt?: (
    matchId: string | null,
    difficulty: Difficulty,
    promptSeed: number | null,
    isRacing: boolean,
  ) => void;
}

export interface UseRoomConnectionResult {
  normalizedCode: string;
  resolvedBaseUrl: string | null;
  room: RoomSnapshot | null;
  roomRef: RefObject<RoomSnapshot | null>;
  connectionState: RoomConnectionState;
  fatalError: FatalRoomError | null;
  actionError: string | null;
  dismissActionError: () => void;
  countdownSeconds: number | null;
  raceFinished: RaceFinishedPayload | null;
  sendWsMessage: (message: ClientWsMessage) => boolean;
}

const SSR_PLACEHOLDER_GUEST_ID = "00000000-0000-4000-8000-000000000000";
const RECONNECT_BACKOFF_MS = [500, 1500, 3500] as const;

const TERMINAL_ERROR_CODES = new Set<string>([
  "ROOM_FULL",
  "ROOM_NOT_FOUND",
  "ROOM_CLOSED",
  "UNAUTHORIZED",
  "RATE_LIMITED",
]);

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

/**
 * Manages a multiplayer room's WebSocket lifecycle, token auth handshake (`hello`),
 * bounded transient reconnect policy (3 retries, reset only on `room_snapshot`),
 * countdown clock, and `ServerWsMessageSchema` parsing.
 */
export function useRoomConnection(
  roomCode: string,
  deps: UseRoomConnectionDeps,
): UseRoomConnectionResult {
  const {
    guest,
    duck,
    userId,
    isAuthPending,
    realtimeBaseUrl,
    createWebSocket,
    fetchAuthToken = fetchRealtimeAuthToken,
    getPromptLength,
    onResetRound,
    onSyncRoundPrompt,
  } = deps;

  const normalizedCode = normalizeRoomCode(roomCode);
  const isCodeValid = RoomCodeSchema.safeParse(normalizedCode).success;
  const resolvedBaseUrl =
    realtimeBaseUrl === undefined
      ? getRealtimeBaseUrl()
      : realtimeBaseUrl?.trim() || null;
  const isGuestReady = guest.guestId !== SSR_PLACEHOLDER_GUEST_ID;

  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [connectionState, setConnectionState] = useState<RoomConnectionState>(
    () => (!isCodeValid || resolvedBaseUrl === null ? "error" : "connecting"),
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
  const [reconnectNonce, setReconnectNonce] = useState<number>(0);

  const wsRef = useRef<WebSocket | null>(null);
  const roomRef = useRef<RoomSnapshot | null>(room);
  roomRef.current = room;
  const fatalErrorRef = useRef<FatalRoomError | null>(fatalError);
  fatalErrorRef.current = fatalError;
  const guestRef = useRef(guest);
  guestRef.current = guest;
  const duckRef = useRef(duck);
  duckRef.current = duck;
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  const fetchAuthTokenRef = useRef(fetchAuthToken);
  fetchAuthTokenRef.current = fetchAuthToken;
  const getPromptLengthRef = useRef(getPromptLength);
  getPromptLengthRef.current = getPromptLength;
  const onResetRoundRef = useRef(onResetRound);
  onResetRoundRef.current = onResetRound;
  const onSyncRoundPromptRef = useRef(onSyncRoundPrompt);
  onSyncRoundPromptRef.current = onSyncRoundPrompt;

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

  const dismissActionError = useCallback(() => {
    setActionError(null);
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

  const handleServerMessage = useCallback((rawData: unknown) => {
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
          countdownTargetLocalMsRef.current = null;
          setCountdownSeconds(null);
          setRaceFinished(null);
          onResetRoundRef.current?.();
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
          onSyncRoundPromptRef.current?.(
            snapshot.matchId,
            snapshot.difficulty,
            snapshot.promptSeed,
            false,
          );
        } else if (snapshot.status === "racing") {
          setRaceFinished(null);
          countdownTargetLocalMsRef.current = null;
          setCountdownSeconds(null);
          onSyncRoundPromptRef.current?.(
            snapshot.matchId,
            snapshot.difficulty,
            snapshot.promptSeed,
            true,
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
        countdownTargetLocalMsRef.current = null;
        setCountdownSeconds(null);
        setRaceFinished(null);
        onSyncRoundPromptRef.current?.(
          msg.matchId,
          msg.difficulty,
          msg.promptSeed,
          true,
        );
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
        const promptLength = getPromptLengthRef.current?.() ?? null;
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
                      msg.status === "finished" && promptLength !== null
                        ? promptLength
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
  }, []);

  // Reset room and round state when navigating to a different room code or changing auth identity.
  useEffect(() => {
    reconnectAttemptsRef.current = 0;
    roomRef.current = null;
    setRoom(null);
    countdownTargetLocalMsRef.current = null;
    setCountdownSeconds(null);
    setRaceFinished(null);
    setActionError(null);
    onResetRoundRef.current?.();
  }, [normalizedCode, resolvedBaseUrl, userId]);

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
      if (userIdRef.current !== null) {
        try {
          const tokenResult = await fetchAuthTokenRef.current();
          if (cancelled) {
            return;
          }
          helloMessage = tokenResult
            ? {
                type: "hello",
                token: tokenResult.token,
                ...(duckRef.current ? { duck: duckRef.current } : {}),
              }
            : {
                type: "hello",
                guestId: guestRef.current.guestId,
                displayName: guestRef.current.displayName,
                ...(duckRef.current ? { duck: duckRef.current } : {}),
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
          ...(duckRef.current ? { duck: duckRef.current } : {}),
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
    if (
      room?.status !== "countdown" ||
      countdownTargetLocalMsRef.current === null
    ) {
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

  return {
    normalizedCode,
    resolvedBaseUrl,
    room,
    roomRef,
    connectionState,
    fatalError,
    actionError,
    dismissActionError,
    countdownSeconds,
    raceFinished,
    sendWsMessage,
  };
}
