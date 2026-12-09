"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  MAX_PLAYERS,
  RoomCodeSchema,
  normalizeRoomCode,
  type Difficulty,
  type PublicRoomSummary,
} from "@typing-game/shared";
import { DIFFICULTY_OPTIONS, getDifficultyLabel } from "@/lib/format";
import {
  RealtimeClientError,
  createPrivateRoom,
  getRealtimeBaseUrl,
  listPublicRooms,
  requestQuickMatch,
} from "@/lib/realtime-client";

export interface MultiplayerLobbyProps {
  realtimeBaseUrl?: string | null;
  pollIntervalMs?: number;
}

const DEFAULT_POLL_INTERVAL_MS = 5_000;

const ROOM_STATUS_LABELS: Record<PublicRoomSummary["status"], string> = {
  waiting: "Waiting",
  countdown: "Starting",
  racing: "Racing",
  finished: "Finished",
  closed: "Closed",
};

type PendingAction = "quick-match" | "private-room" | null;

/**
 * Interactive multiplayer lobby for Quick Play matchmaking, private room creation,
 * room-code joining, and live public room browsing.
 */
export function MultiplayerLobby({
  realtimeBaseUrl,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
}: MultiplayerLobbyProps) {
  const router = useRouter();
  const resolvedBaseUrl =
    realtimeBaseUrl === undefined
      ? getRealtimeBaseUrl()
      : realtimeBaseUrl?.trim() || null;

  const [difficulty, setDifficulty] = useState<Difficulty>("easy");
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [roomCodeInput, setRoomCodeInput] = useState("");
  const [joinError, setJoinError] = useState<string | null>(null);

  const [rooms, setRooms] = useState<PublicRoomSummary[]>([]);
  const [isLoadingRooms, setIsLoadingRooms] = useState<boolean>(
    resolvedBaseUrl !== null,
  );
  const [roomsOfflineError, setRoomsOfflineError] = useState<string | null>(
    null,
  );

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!resolvedBaseUrl) {
      setIsLoadingRooms(false);
      setRooms([]);
      setRoomsOfflineError(null);
      return;
    }

    let cancelled = false;
    let inFlight = false;
    const baseUrl = resolvedBaseUrl;

    setIsLoadingRooms(true);

    async function fetchRooms() {
      if (cancelled || inFlight) {
        return;
      }
      inFlight = true;
      try {
        const response = await listPublicRooms(baseUrl);
        if (cancelled) {
          return;
        }
        setRooms(response.rooms);
        setRoomsOfflineError(null);
        setIsLoadingRooms(false);
      } catch {
        if (cancelled) {
          return;
        }
        setRoomsOfflineError(
          "Realtime server is currently unreachable. Public rooms and matchmaking will resume once it is back online.",
        );
        setIsLoadingRooms(false);
      } finally {
        inFlight = false;
      }
    }

    const intervalMs = pollIntervalMs > 0 ? pollIntervalMs : DEFAULT_POLL_INTERVAL_MS;
    let intervalId: ReturnType<typeof setInterval> | null = null;

    function startPolling() {
      if (cancelled || intervalId !== null) {
        return;
      }
      intervalId = setInterval(() => {
        if (typeof document !== "undefined" && document.hidden) {
          return;
        }
        void fetchRooms();
      }, intervalMs);
    }

    function stopPolling() {
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
    }

    function handleVisibilityChange() {
      if (cancelled || typeof document === "undefined") {
        return;
      }
      if (document.hidden) {
        stopPolling();
      } else {
        void fetchRooms();
        stopPolling();
        startPolling();
      }
    }

    if (typeof document === "undefined" || !document.hidden) {
      void fetchRooms();
      startPolling();
    }

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }

    return () => {
      cancelled = true;
      stopPolling();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    };
  }, [resolvedBaseUrl, pollIntervalMs]);

  async function launchRoom(action: Exclude<PendingAction, null>) {
    if (!resolvedBaseUrl || pendingAction !== null) {
      return;
    }

    setPendingAction(action);
    setActionError(null);

    try {
      const response =
        action === "quick-match"
          ? await requestQuickMatch(resolvedBaseUrl, difficulty)
          : await createPrivateRoom(resolvedBaseUrl, difficulty);

      if (!isMountedRef.current) {
        return;
      }
      router.push(`/room/${response.roomCode}`);
    } catch (error: unknown) {
      if (!isMountedRef.current) {
        return;
      }
      const message =
        error instanceof RealtimeClientError
          ? error.message
          : "Unable to connect to the multiplayer server right now.";
      setActionError(message);
    } finally {
      if (isMountedRef.current) {
        setPendingAction(null);
      }
    }
  }

  function handleJoinSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = normalizeRoomCode(roomCodeInput);
    const parsed = RoomCodeSchema.safeParse(normalized);

    if (!parsed.success) {
      setJoinError(
        "Enter a valid 6-character room code using A–Z (excluding O/I) and 2–9.",
      );
      return;
    }

    setJoinError(null);
    router.push(`/room/${parsed.data}`);
  }

  const isOffline = !resolvedBaseUrl;

  return (
    <section
      aria-label="Multiplayer lobby"
      className="flex flex-col gap-6"
    >
      {isOffline ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-alt)]/60 px-4 py-3 text-sm text-[var(--muted)]"
        >
          <span>
            Multiplayer realtime server is not configured. Configure{" "}
            <code className="rounded bg-[var(--surface)] px-1.5 py-0.5 text-xs text-[var(--text)]">
              NEXT_PUBLIC_REALTIME_URL
            </code>{" "}
            or practice solo in the meantime.
          </span>
          <Link
            href="/"
            className="text-xs font-medium text-[var(--accent)] underline-offset-2 hover:underline"
          >
            Solo Arena
          </Link>
        </div>
      ) : null}

      {!isOffline && roomsOfflineError ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-alt)]/60 px-4 py-3 text-sm text-[var(--muted)]"
        >
          <span>{roomsOfflineError}</span>
          <Link
            href="/"
            className="text-xs font-medium text-[var(--accent)] underline-offset-2 hover:underline"
          >
            Solo Arena
          </Link>
        </div>
      ) : null}

      <div className="grid gap-5 md:grid-cols-2">
        <div className="flex flex-col justify-between gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-sm">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[var(--text)]">
                Start a Duck Race
              </h2>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-0.5 text-xs tabular-nums text-[var(--muted)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" aria-hidden="true" />
                Up to {MAX_PLAYERS} players
              </span>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-[var(--muted)]">
                Prompt Difficulty
              </span>
              <div
                role="group"
                aria-label="Difficulty"
                className="flex flex-wrap items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/60 p-1"
              >
                {DIFFICULTY_OPTIONS.map((tier) => {
                  const isSelected = difficulty === tier.id;
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setDifficulty(tier.id)}
                      className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        isSelected
                          ? "bg-[var(--surface)] text-[var(--accent)]"
                          : "text-[var(--muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      <span>{tier.label}</span>
                      <span className="text-[11px] opacity-75">
                        {tier.hint}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={isOffline || pendingAction !== null}
                onClick={() => void launchRoom("quick-match")}
                className="inline-flex flex-1 items-center justify-center rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {pendingAction === "quick-match"
                  ? "Quick Play — Joining…"
                  : "Quick Play"}
              </button>
              <button
                type="button"
                disabled={isOffline || pendingAction !== null}
                onClick={() => void launchRoom("private-room")}
                className="inline-flex flex-1 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2.5 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {pendingAction === "private-room"
                  ? "Create Private Room — Creating…"
                  : "Create Private Room"}
              </button>
            </div>

            {actionError ? (
              <p
                role="alert"
                className="rounded-lg border border-[var(--error)]/40 bg-[var(--error)]/10 px-3 py-2 text-xs text-[var(--error)]"
              >
                {actionError}
              </p>
            ) : null}
          </div>
        </div>

        <form
          onSubmit={handleJoinSubmit}
          noValidate
          className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5"
        >
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-[var(--text)]">
              Join by Room Code
            </h2>
            <p className="text-xs leading-relaxed text-[var(--muted)]">
              Enter a 6-character invite code shared by a friend to jump
              directly into their room.
            </p>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="room-code-input"
              className="block text-xs font-medium text-[var(--muted)]"
            >
              Room code
            </label>
            <div className="flex gap-2">
              <input
                id="room-code-input"
                type="text"
                value={roomCodeInput}
                onChange={(event) => {
                  setRoomCodeInput(event.target.value);
                  if (joinError) {
                    setJoinError(null);
                  }
                }}
                placeholder="AB2C3D"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={joinError ? "true" : undefined}
                aria-describedby={joinError ? "room-code-error" : undefined}
                className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 font-mono text-sm uppercase tracking-widest text-[var(--text)] placeholder:text-[var(--muted)]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Join Room
              </button>
            </div>

            {joinError ? (
              <p
                id="room-code-error"
                role="alert"
                className="text-xs text-[var(--error)]"
              >
                {joinError}
              </p>
            ) : null}
          </div>
        </form>
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[var(--text)]">
            Open Public Rooms
          </h2>
          <span className="inline-flex items-center gap-1.5 text-xs tabular-nums text-[var(--muted)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" aria-hidden="true" />
            {rooms.length} {rooms.length === 1 ? "room" : "rooms"} ·{" "}
            {MAX_PLAYERS} players max
          </span>
        </div>

        {isLoadingRooms ? (
          <div
            role="status"
            aria-live="polite"
            className="px-5 py-10 text-center text-sm text-[var(--muted)]"
          >
            Loading open public rooms…
          </div>
        ) : (isOffline || roomsOfflineError) && rooms.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-[var(--muted)]">
            Public room list is unavailable while the realtime server is offline.
          </div>
        ) : rooms.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-5 py-10 text-center">
            <p className="max-w-md text-sm text-[var(--muted)]">
              No open public rooms right now. Start a Quick Play match to open
              one, or create a private room to race against the Pacer Bot.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {rooms.map((room) => (
              <li
                key={room.roomCode}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-[var(--surface-alt)]/40"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-sm font-semibold tracking-wider text-[var(--text)]">
                    {room.roomCode}
                  </span>
                  <span className="rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-medium text-[var(--muted)]">
                    {getDifficultyLabel(room.difficulty)}
                  </span>
                  <span className="text-xs tabular-nums text-[var(--text)]">
                    {room.playerCount} / {room.maxPlayers}
                  </span>
                  <span className="rounded-full border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                    {ROOM_STATUS_LABELS[room.status]}
                  </span>
                </div>

                <Link
                  href={`/room/${room.roomCode}`}
                  className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  Join
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
