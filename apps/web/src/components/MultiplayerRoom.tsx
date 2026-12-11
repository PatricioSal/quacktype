"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  applyKeystroke,
  buildCompletedSprint,
  buildWordStartOffsets,
  calculateMetrics,
  computeLiveSprintStats,
  computeTypingCharIndex,
  createTypingState,
  generatePrompt,
  recordPasteBlocked,
  resolveDuckCosmetics,
  type CompletedSprint,
  type Difficulty,
  type GeneratedPrompt,
  type PacerBotSpeed,
  type RoomPlayerState,
  type TypingState,
} from "@typing-game/shared";
import { useRoomConnection } from "../hooks/useRoomConnection";
import { useAuthSession } from "../lib/auth-client";
import { RealtimeClientError, requestQuickMatch } from "../lib/realtime-client";
import { playCountdownBeep, playKeyClick } from "../lib/sound";
import { useActiveRoom, type ActiveRoomStatus } from "./ActiveRoomProvider";
import { LiveHud } from "./LiveHud";
import { MultiplayerPodium } from "./MultiplayerPodium";
import { usePreferences } from "./PreferencesProvider";
import { RaceTrack, SharedDuckSprintRail, getRivalColor } from "./RaceTrack";
import { RoomLobbyPanel } from "./RoomLobbyPanel";
import { BOX_WIDTH_CLASS, TypingPrompt } from "./TypingPrompt";

export interface MultiplayerRoomProps {
  roomCode: string;
  realtimeBaseUrl?: string | null;
  createWebSocket?: (url: string) => WebSocket;
}

const PROGRESS_THROTTLE_MS = 250;
const MAX_PROGRESS_PER_SEC = 7;

/**
 * Live 4-player Strict Word Lock race room connected to the room Durable Object over WebSockets.
 */
export function MultiplayerRoom({
  roomCode,
  realtimeBaseUrl,
  createWebSocket,
}: MultiplayerRoomProps) {
  const router = useRouter();
  const { guest, visual, activeLayout, canCustomizeLayout } = usePreferences();
  const selfDuck = useMemo(
    () => resolveDuckCosmetics(visual.duck),
    [visual.duck],
  );
  const { user, isPending: isAuthPending } = useAuthSession();
  const { reportRoomState, leaveRoom, requestLeave } = useActiveRoom();
  const userId = user?.id ?? null;

  const [prompt, setPrompt] = useState<GeneratedPrompt | null>(null);
  const [typingState, setTypingState] = useState<TypingState>(() =>
    createTypingState("", "strict_word_lock"),
  );
  const [completedSprint, setCompletedSprint] =
    useState<CompletedSprint | null>(null);
  const [tickNowMs, setTickNowMs] = useState<number | null>(null);
  const [pacerDemoSpeed, setPacerDemoSpeed] = useState<PacerBotSpeed>(80);
  const [isFindingNewMatch, setIsFindingNewMatch] = useState<boolean>(false);
  const [findMatchError, setFindMatchError] = useState<string | null>(null);
  const [showGoFlash, setShowGoFlash] = useState<boolean>(false);

  const promptRef = useRef<GeneratedPrompt | null>(prompt);
  promptRef.current = prompt;
  const typingStateRef = useRef<TypingState>(typingState);
  typingStateRef.current = typingState;
  const activeMatchIdRef = useRef<string | null>(null);
  const localRaceStartMsRef = useRef<number | null>(null);
  const progressSentTimestampsRef = useRef<number[]>([]);
  const isMountedRef = useRef<boolean>(true);
  const goFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevVisualStatusRef = useRef<ActiveRoomStatus | null>(null);
  const countdownCycleIdRef = useRef<number>(0);
  const playedTicksRef = useRef<Set<number>>(new Set());
  const playedGoCycleRef = useRef<number | null>(null);
  const prevSoundStatusRef = useRef<ActiveRoomStatus | null>(null);
  const lastCountdownMatchIdRef = useRef<string | null>(null);

  const clearGoFlashTimer = useCallback(() => {
    if (goFlashTimerRef.current !== null) {
      clearTimeout(goFlashTimerRef.current);
      goFlashTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearGoFlashTimer();
    };
  }, [clearGoFlashTimer]);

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
    promptRef.current = null;
    clearGoFlashTimer();
    const blank = createTypingState("", "strict_word_lock");
    typingStateRef.current = blank;
    setPrompt(null);
    setTypingState(blank);
    setCompletedSprint(null);
    setTickNowMs(null);
    setShowGoFlash(false);
  }, [clearGoFlashTimer]);

  const syncRoundPrompt = useCallback(
    (
      matchId: string | null,
      difficulty: Difficulty,
      promptSeed: number | null,
      isRacing: boolean,
    ) => {
      if (isRacing) {
        const now = Date.now();
        if (activeMatchIdRef.current !== matchId) {
          localRaceStartMsRef.current = now;
          progressSentTimestampsRef.current = [];
          setTickNowMs(now);
        } else if (localRaceStartMsRef.current === null) {
          localRaceStartMsRef.current = now;
          setTickNowMs(now);
        }
      }
      ensurePromptForRound(matchId, difficulty, promptSeed);
    },
    [ensurePromptForRound],
  );

  const handleResetRound = useCallback(() => {
    resetRoundClientState();
    setFindMatchError(null);
    setIsFindingNewMatch(false);
  }, [resetRoundClientState]);

  const getPromptLength = useCallback(
    () => promptRef.current?.text.length ?? null,
    [],
  );

  const {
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
  } = useRoomConnection(roomCode, {
    guest,
    duck: visual.duck,
    userId,
    isAuthPending,
    realtimeBaseUrl,
    createWebSocket,
    getPromptLength,
    onResetRound: handleResetRound,
    onSyncRoundPrompt: syncRoundPrompt,
  });

  const syncedRoomStatus: ActiveRoomStatus = fatalError
    ? "closed"
    : !room
      ? "connecting"
      : room.status;
  const syncedCountdownSeconds =
    syncedRoomStatus === "countdown" ? countdownSeconds : null;

  useEffect(() => {
    reportRoomState({
      status: syncedRoomStatus,
      countdownSeconds: syncedCountdownSeconds,
    });
  }, [reportRoomState, syncedRoomStatus, syncedCountdownSeconds]);

  // Flash a brief non-interactive "GO!" overlay on countdown -> racing transition.
  useEffect(() => {
    const prevStatus = prevVisualStatusRef.current;
    prevVisualStatusRef.current = syncedRoomStatus;

    if (prevStatus === "countdown" && syncedRoomStatus === "racing") {
      clearGoFlashTimer();
      setShowGoFlash(true);
      goFlashTimerRef.current = setTimeout(() => {
        goFlashTimerRef.current = null;
        setShowGoFlash(false);
      }, 700);
      return;
    }

    if (syncedRoomStatus !== "racing") {
      clearGoFlashTimer();
      setShowGoFlash(false);
    }
  }, [clearGoFlashTimer, syncedRoomStatus]);

  const currentMatchId = room?.matchId ?? null;

  // Play countdown tick (3, 2, 1) and race-start chime once per cycle regardless of soundEnabled.
  useEffect(() => {
    const prevStatus = prevSoundStatusRef.current;

    if (syncedRoomStatus === "countdown") {
      if (
        prevStatus !== "countdown" ||
        lastCountdownMatchIdRef.current !== currentMatchId
      ) {
        countdownCycleIdRef.current += 1;
        playedTicksRef.current.clear();
        lastCountdownMatchIdRef.current = currentMatchId;
      }

      if (
        syncedCountdownSeconds !== null &&
        syncedCountdownSeconds >= 1 &&
        syncedCountdownSeconds <= 3 &&
        !playedTicksRef.current.has(syncedCountdownSeconds)
      ) {
        playedTicksRef.current.add(syncedCountdownSeconds);
        playCountdownBeep("tick");
      }
    } else if (syncedRoomStatus === "racing") {
      if (
        prevStatus === "countdown" &&
        playedGoCycleRef.current !== countdownCycleIdRef.current
      ) {
        playedGoCycleRef.current = countdownCycleIdRef.current;
        playCountdownBeep("go");
      }
      playedTicksRef.current.clear();
      lastCountdownMatchIdRef.current = null;
    } else {
      playedTicksRef.current.clear();
      lastCountdownMatchIdRef.current = null;
    }

    prevSoundStatusRef.current = syncedRoomStatus;
  }, [currentMatchId, syncedCountdownSeconds, syncedRoomStatus]);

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

  const recordBlockedPasteAttempt = useCallback(() => {
    if (!canTypeRef.current) {
      return;
    }
    const next = recordPasteBlocked(typingStateRef.current);
    typingStateRef.current = next;
    setTypingState(next);
  }, []);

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
        playKeyClick(
          isErrorKeystroke ? "error" : "normal",
          visual.soundPack ?? "classic",
        );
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
        const charIndex = computeTypingCharIndex(next, wordStartOffsets);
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
          accuracyBps: computed.accuracyBps,
        });
        if (sent) {
          progressSentTimestampsRef.current = [...recent, now];
        }
      }
    },
    [roomRef, sendWsMessage, visual.soundEnabled, wordStartOffsets],
  );

  const liveStats = useMemo(
    () =>
      computeLiveSprintStats({
        state: typingState,
        completedSprint,
        tickNowMs,
        raceStartMsOverride: localRaceStartMsRef.current,
        wordStartOffsets,
      }),
    [completedSprint, tickNowMs, typingState, wordStartOffsets],
  );

  // Overlay live local racer telemetry onto selfPlayer so RaceTrack shows smooth local updates
  // (the server excludes the sender socket when broadcasting player_progress).
  const trackPlayers = useMemo(() => {
    if (!room) {
      return [];
    }
    return room.players.map((p) => {
      if (p.playerId !== selfPlayer?.playerId) {
        return p;
      }
      if (
        room.status === "racing" &&
        selfPlayer.role === "racer" &&
        selfPlayer.status === "connected"
      ) {
        return {
          ...p,
          duck: selfDuck,
          completedWords: typingState.currentWordIndex,
          charIndex: liveStats.charIndex,
          wpmTenths: liveStats.wpmTenths,
          accuracyBps: liveStats.accuracyBps,
        };
      }
      return { ...p, duck: selfDuck };
    });
  }, [liveStats, room, selfDuck, selfPlayer, typingState.currentWordIndex]);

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
  }, [isFindingNewMatch, resolvedBaseUrl, roomRef, router]);

  const showRaceTrack =
    room !== null &&
    (room.status === "countdown" || room.status === "racing") &&
    (activeLayout.raceTrackPosition === "top" ||
      activeLayout.raceTrackPosition === "right");
  const isRightTrack =
    showRaceTrack && activeLayout.raceTrackPosition === "right";
  const showRivalCursors = visual.showRivalCursors ?? true;
  const showInlineCursors =
    showRivalCursors &&
    (activeLayout.raceTrackPosition === "inline-only" ||
      activeLayout.rivalDisplay === "inline-cursors" ||
      activeLayout.rivalDisplay === "both");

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

  const rivalCursorsByCell = useMemo(() => {
    const map = new Map<string, RoomPlayerState[]>();
    if (!prompt || activeRivals.length === 0) {
      return map;
    }
    const wordCount = prompt.words.length;
    for (const rival of activeRivals) {
      if (rival.completedWords < 0) {
        continue;
      }
      const wordIndex =
        rival.completedWords >= wordCount ? wordCount - 1 : rival.completedWords;
      const targetWord = prompt.words[wordIndex] ?? "";
      if (targetWord.length === 0) {
        continue;
      }
      const wordStart = wordStartOffsets[wordIndex] ?? 0;
      const localOffset = Math.max(
        0,
        Math.min(targetWord.length - 1, rival.charIndex - wordStart),
      );
      const key = `${wordIndex}:${localOffset}`;
      const existing = map.get(key);
      if (existing) {
        existing.push(rival);
      } else {
        map.set(key, [rival]);
      }
    }
    return map;
  }, [activeRivals, prompt, wordStartOffsets]);

  const renderRivalMarkers = useCallback(
    (wordIndex: number, charIndex: number) => {
      if (!room) {
        return null;
      }
      const cellRivals = rivalCursorsByCell.get(`${wordIndex}:${charIndex}`);
      if (!cellRivals || cellRivals.length === 0) {
        return null;
      }
      return cellRivals.map((rival) => (
        <span
          key={rival.playerId}
          aria-hidden="true"
          data-rival-cursor={rival.playerId}
          data-rival-name={rival.displayName}
          title={`${rival.displayName} (${(rival.wpmTenths / 10).toFixed(0)} WPM)`}
          className="pointer-events-none absolute -left-[1px] -top-[0.1em] bottom-[0.1em] w-[2px] rounded-full opacity-90"
          style={{
            backgroundColor: getRivalColor(
              room.players,
              rival.playerId,
              room.selfPlayerId,
            ),
          }}
        />
      ));
    },
    [rivalCursorsByCell, room],
  );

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
              onClick={leaveRoom}
              className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Back to Lobby
            </Link>

            <Link
              href="/"
              onClick={leaveRoom}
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

  const renderRoomTopBar = (
    activeRoom: NonNullable<typeof room>,
    showSpectatorBadge: boolean,
  ) => (
    <div
      data-testid="room-top-bar"
      className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono font-semibold tracking-wider text-[var(--text)]">
          Room {activeRoom.roomCode}
        </span>
        <span aria-hidden="true">·</span>
        <span className="capitalize">{activeRoom.difficulty}</span>
        <span aria-hidden="true">·</span>
        <span>Strict Word Lock</span>
      </div>

      <div className="flex items-center gap-2">
        {showSpectatorBadge && selfPlayer?.role === "spectator" ? (
          <span className="rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2.5 py-0.5 font-medium text-[var(--accent)]">
            Spectating
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => requestLeave("/multiplayer")}
          className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[var(--error)]/50 hover:text-[var(--error)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          Leave room
        </button>
      </div>
    </div>
  );

  const isCountdown = room?.status === "countdown";
  const countdownDisplay = countdownSeconds ?? 3;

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
            onClick={dismissActionError}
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
        <>
          {renderRoomTopBar(room, false)}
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
        </>
      ) : room.status === "finished" && raceFinished ? (
        <>
          {renderRoomTopBar(room, false)}
          <MultiplayerPodium
            room={room}
            results={raceFinished.results}
            isRanked={raceFinished.isRanked}
            podiumEndsAt={raceFinished.podiumEndsAt}
            selfPlayer={selfPlayer}
            completedSprint={completedSprint}
            sparklinePosition={activeLayout.sparklinePosition}
            isGuestUser={selfPlayer ? selfPlayer.isGuest : user === null}
            celebratePodium={
              canCustomizeLayout &&
              selfPlayer?.placement !== null &&
              selfPlayer?.placement !== undefined &&
              selfPlayer.placement <= 3
            }
            onRematch={() => sendWsMessage({ type: "rematch" })}
            onFindNewMatch={() => void handleFindNewMatch()}
            onLeave={leaveRoom}
            isFindingNewMatch={isFindingNewMatch}
            findMatchError={findMatchError}
          />
        </>
      ) : (
        <div className="flex flex-col gap-5">
          {renderRoomTopBar(room, true)}

          <LiveHud
            wpm={liveStats.wpm}
            accuracyPercent={liveStats.accuracyPercent}
            progressPercent={liveStats.progressPercent}
            elapsedSec={liveStats.elapsedSec}
            showWpm={visual.showLiveWpm}
            showAccuracy={visual.showLiveAccuracy}
            density={activeLayout.hudDensity}
            duck={selfDuck}
            showDuckTrack={false}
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
                    {liveStats.wpm.toFixed(1)} WPM ·{" "}
                    {liveStats.accuracyPercent.toFixed(1)}% accuracy · Waiting
                    for remaining racers…
                  </p>
                </div>
              ) : (
                <div className="relative min-h-40">
                  <div
                    data-blurred={isCountdown ? "true" : undefined}
                    aria-hidden={isCountdown ? "true" : undefined}
                    className={
                      isCountdown
                        ? "blur-md select-none pointer-events-none"
                        : undefined
                    }
                  >
                    <TypingPrompt
                      prompt={prompt}
                      typingState={typingState}
                      caretStyle={visual.caretStyle}
                      smoothCaret={visual.smoothCaret}
                      disabled={!canType}
                      onKeystroke={commitKeystroke}
                      onPasteBlocked={recordBlockedPasteAttempt}
                      renderRivalMarkers={
                        activeRivals.length > 0 ? renderRivalMarkers : undefined
                      }
                    />
                  </div>

                  {isCountdown ? (
                    <div
                      role="status"
                      aria-live="assertive"
                      data-testid="race-countdown"
                      className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-1 rounded-xl bg-[var(--bg)]/45 px-4 text-center"
                    >
                      <span className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">
                        Get ready
                      </span>
                      <span
                        key={countdownDisplay}
                        className="font-mono text-7xl font-black tabular-nums text-[var(--accent)] sm:text-8xl motion-safe:animate-countdown-pop"
                      >
                        {countdownDisplay}
                      </span>
                    </div>
                  ) : null}

                  {showGoFlash ? (
                    <div
                      aria-hidden="true"
                      data-testid="race-go"
                      className="pointer-events-none select-none absolute inset-0 z-20 flex items-center justify-center rounded-xl"
                    >
                      <span className="font-mono text-6xl font-black tracking-tight text-[var(--accent)] sm:text-7xl motion-safe:animate-go-flash">
                        GO!
                      </span>
                    </div>
                  ) : null}
                </div>
              )}

              {isRightTrack ? (
                <SharedDuckSprintRail
                  players={trackPlayers}
                  selfPlayerId={room.selfPlayerId}
                  totalWords={prompt?.words.length ?? room.totalWords}
                  promptLength={prompt?.text.length}
                />
              ) : null}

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
