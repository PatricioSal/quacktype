"use client";

import { useEffect, useRef, useState } from "react";
import {
  MAX_PLAYERS,
  PACER_BOT_SPEEDS,
  type Difficulty,
  type PacerBotSpeed,
  type RoomPlayerState,
  type RoomSnapshot,
} from "@typing-game/shared";

export interface RoomLobbyPanelProps {
  room: RoomSnapshot;
  selfPlayer: RoomPlayerState | null;
  pacerDemoSpeed: PacerBotSpeed;
  onChangePacerDemoSpeed: (speed: PacerBotSpeed) => void;
  onSetDifficulty: (difficulty: Difficulty) => void;
  onConfigurePacerBot: (enabled: boolean, targetWpm?: PacerBotSpeed) => void;
  onStartMatch: () => void;
  onStartPacerMatch: (targetWpm: PacerBotSpeed) => void;
}

const DIFFICULTIES: readonly { id: Difficulty; label: string }[] = [
  { id: "easy", label: "Easy" },
  { id: "medium", label: "Medium" },
  { id: "hard", label: "Hard" },
];

/**
 * Pre-race room waiting panel showing invite code, N / 4 roster,
 * private host controls, public auto-start / solo Pacer Bot option, and spectator banner.
 */
export function RoomLobbyPanel({
  room,
  selfPlayer,
  pacerDemoSpeed,
  onChangePacerDemoSpeed,
  onSetDifficulty,
  onConfigurePacerBot,
  onStartMatch,
  onStartPacerMatch,
}: RoomLobbyPanelProps) {
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const isPrivate = room.visibility === "private";
  const isHost = Boolean(selfPlayer?.isHost);
  const isSpectator = selfPlayer?.role === "spectator";
  const humanCount = room.players.filter((p) => p.role !== "bot").length;
  const hasRacer = room.players.some((p) => p.role === "racer");
  const canToggleBot = humanCount < MAX_PLAYERS;

  const handleCopyInviteLink = async () => {
    const invitePath = `/room/${room.roomCode}`;
    const origin =
      typeof window !== "undefined" &&
      window.location?.origin &&
      window.location.origin !== "null"
        ? window.location.origin
        : "";
    const inviteUrl = origin ? `${origin}${invitePath}` : invitePath;

    try {
      await navigator.clipboard?.writeText(inviteUrl);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch {
      // Clipboard write may be unavailable in restricted contexts.
    }
  };

  return (
    <section
      aria-label="Room lobby"
      data-testid="room-lobby-panel"
      className="flex flex-col gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-mono text-lg font-semibold tracking-widest text-[var(--text)]">
            {room.roomCode}
          </span>
          <span className="rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-0.5 text-xs font-medium text-[var(--muted)]">
            {isPrivate ? "Private Room" : "Public Room"}
          </span>
          <span className="rounded-full border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-2.5 py-0.5 text-xs font-medium text-[var(--accent)]">
            Strict Word Lock
          </span>
          <span className="rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-0.5 text-xs text-[var(--muted)]">
            {room.isRanked ? "Ranked" : "Unranked"}
          </span>
        </div>

        <button
          type="button"
          onClick={() => void handleCopyInviteLink()}
          className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          {copied ? "Copied!" : "Copy Invite Link"}
        </button>
      </div>

      {isSpectator ? (
        <div
          role="status"
          className="rounded-lg border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-4 py-2.5 text-xs font-medium text-[var(--text)]"
        >
          You are spectating this room. You will join as a racer in the next
          round.
        </div>
      ) : null}

      <div className="grid gap-5 md:grid-cols-2">
        <div className="flex flex-col gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/35 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
              Racers
            </h2>
            <span className="text-xs font-semibold tabular-nums text-[var(--text)]">
              {room.players.length} / {room.maxPlayers}
            </span>
          </div>

          <ul className="divide-y divide-[var(--border)]">
            {room.players.map((player) => {
              const isSelf = player.playerId === room.selfPlayerId;
              return (
                <li
                  key={player.playerId}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs first:pt-0 last:pb-0"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`truncate font-medium ${
                        isSelf ? "text-[var(--accent)]" : "text-[var(--text)]"
                      }`}
                    >
                      {player.displayName}
                    </span>
                    {isSelf ? (
                      <span className="rounded border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                        You
                      </span>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {player.isHost ? (
                      <span className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text)]">
                        Host
                      </span>
                    ) : null}
                    {player.role === "bot" ? (
                      <span className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted)]">
                        Bot
                      </span>
                    ) : null}
                    {player.role === "spectator" ? (
                      <span className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted)]">
                        Spectator
                      </span>
                    ) : null}
                    {player.isGuest ? (
                      <span className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
                        Guest
                      </span>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="flex flex-col justify-between gap-4 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/35 p-4">
          {isPrivate && isHost ? (
            <>
              <div className="flex flex-col gap-4">
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-[var(--muted)]">
                    Difficulty
                  </span>
                  <div
                    role="group"
                    aria-label="Room difficulty"
                    className="inline-flex w-full items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1"
                  >
                    {DIFFICULTIES.map((tier) => {
                      const isSelected = room.difficulty === tier.id;
                      return (
                        <button
                          key={tier.id}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => onSetDifficulty(tier.id)}
                          className={`flex-1 rounded-md px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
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
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--muted)]">
                      Pacer Bot
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-label="Pacer Bot"
                      aria-checked={room.pacerBotEnabled}
                      disabled={!room.pacerBotEnabled && !canToggleBot}
                      onClick={() =>
                        onConfigurePacerBot(
                          !room.pacerBotEnabled,
                          room.pacerBotSpeed,
                        )
                      }
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50 ${
                        room.pacerBotEnabled
                          ? "border-[var(--accent)]/60 bg-[var(--accent)]/10 text-[var(--accent)]"
                          : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      {room.pacerBotEnabled ? "Enabled" : "Disabled"}
                    </button>
                  </div>

                  <div
                    role="group"
                    aria-label="Pacer Bot speed"
                    className="inline-flex w-full items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1"
                  >
                    {PACER_BOT_SPEEDS.map((speed) => {
                      const isSelected = room.pacerBotSpeed === speed;
                      return (
                        <button
                          key={speed}
                          type="button"
                          aria-pressed={isSelected}
                          disabled={!canToggleBot && !room.pacerBotEnabled}
                          onClick={() =>
                            onConfigurePacerBot(true, speed)
                          }
                          className={`flex-1 rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50 ${
                            isSelected
                              ? "bg-[var(--surface-alt)] text-[var(--accent)]"
                              : "text-[var(--muted)] hover:text-[var(--text)]"
                          }`}
                        >
                          {speed} WPM
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={!hasRacer}
                onClick={onStartMatch}
                className="inline-flex w-full items-center justify-center rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Start Match
              </button>
            </>
          ) : isPrivate ? (
            <div className="flex flex-col gap-2 text-xs text-[var(--muted)]">
              <p className="font-medium text-[var(--text)]">
                Waiting for the host to start the match…
              </p>
              <p>
                Difficulty:{" "}
                <span className="capitalize text-[var(--text)]">
                  {room.difficulty}
                </span>
                {room.pacerBotEnabled
                  ? ` · Pacer Bot (${room.pacerBotSpeed} WPM)`
                  : ""}
              </p>
            </div>
          ) : (
            <div className="flex flex-col justify-between gap-4">
              <div className="space-y-1.5 text-xs">
                <p className="font-medium text-[var(--text)]">
                  Public Matchmaking Room
                </p>
                <p className="text-[var(--muted)]">
                  Match auto-starts when 2+ players join (up to {MAX_PLAYERS}{" "}
                  racers).
                </p>
              </div>

              {humanCount === 1 && !isSpectator ? (
                <div className="space-y-2.5 border-t border-[var(--border)] pt-3">
                  <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                    <span>Solo warm-up</span>
                    <span className="tabular-nums">Unranked</span>
                  </div>
                  <div
                    role="group"
                    aria-label="Pacer Bot speed"
                    className="inline-flex w-full items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1"
                  >
                    {PACER_BOT_SPEEDS.map((speed) => {
                      const isSelected = pacerDemoSpeed === speed;
                      return (
                        <button
                          key={speed}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => onChangePacerDemoSpeed(speed)}
                          className={`flex-1 rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                            isSelected
                              ? "bg-[var(--surface-alt)] text-[var(--accent)]"
                              : "text-[var(--muted)] hover:text-[var(--text)]"
                          }`}
                        >
                          {speed} WPM
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => onStartPacerMatch(pacerDemoSpeed)}
                    className="inline-flex w-full items-center justify-center rounded-lg border border-[var(--accent)]/60 bg-[var(--accent)]/10 px-4 py-2 text-xs font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    Race vs. Pacer Bot
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
