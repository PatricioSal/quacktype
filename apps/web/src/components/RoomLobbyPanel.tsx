"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  MAX_PLAYERS,
  PACER_BOT_SPEEDS,
  getDeterministicDuck,
  resolveDuckCosmetics,
  type Difficulty,
  type PacerBotSpeed,
  type RoomPlayerState,
  type RoomSnapshot,
} from "@typing-game/shared";
import { DIFFICULTY_OPTIONS, extractPublicPlayerUserId } from "@/lib/format";
import { DuckAvatar } from "./DuckAvatar";
import { PlayerBadge } from "./PlayerBadge";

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
      className="flex flex-col gap-5"
    >
      {/* Top Status Strip matching Mockup 06 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
            {isPrivate ? "Private Room" : "Public Room"} ·
          </span>
          <span className="font-mono text-sm font-bold tracking-widest text-[var(--text)]">
            <span aria-hidden="true" className="text-[var(--muted)]">#</span>
            <span>{room.roomCode}</span>
          </span>
          <button
            type="button"
            onClick={() => void handleCopyInviteLink()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </svg>
            <span>{copied ? "Copied!" : "Copy Invite Link"}</span>
          </button>
          <span className="rounded-full border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent)]">
            Strict Word Lock
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-0.5 text-xs text-[var(--muted)]">
            {room.isRanked ? "Ranked" : "Unranked"}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1 font-mono text-xs font-semibold tabular-nums text-[var(--text)]">
            <span className="h-2 w-2 rounded-full bg-[#22c55e]" aria-hidden="true" />
            <span>
              {room.players.length} / {room.maxPlayers}
            </span>
            <span className="text-[10px] font-medium tracking-wider text-[var(--muted)]">
              RACERS
            </span>
          </span>
        </div>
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
        <div className="flex flex-col gap-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--text)]">
              Racers Roster
            </h2>
            <span className="text-xs tabular-nums text-[var(--muted)]">
              {room.players.filter((p) => p.role !== "bot").length} ready
            </span>
          </div>

          <ul className="flex flex-col gap-2.5">
            {room.players.map((player) => {
              const isSelf = player.playerId === room.selfPlayerId;
              const publicUserId = extractPublicPlayerUserId(player);
              const playerDuck =
                player.role === "bot"
                  ? { finish: "cyber-duck" as const, accessory: "none" as const, trail: "minimal-line" as const }
                  : player.duck
                    ? resolveDuckCosmetics(player.duck)
                    : getDeterministicDuck(player.playerId);
              return (
                <li
                  key={player.playerId}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
                    isSelf
                      ? "border-[var(--accent)]/40 bg-[var(--surface-alt)]/75"
                      : "border-[var(--border)] bg-[var(--surface-alt)]/35"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <DuckAvatar duck={playerDuck} size={28} framed />
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      {publicUserId ? (
                        <Link
                          href={`/players/${encodeURIComponent(publicUserId)}`}
                          className={`truncate text-sm font-medium transition-colors hover:text-[var(--accent)] hover:underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                            isSelf ? "text-[var(--accent)]" : "text-[var(--text)]"
                          }`}
                        >
                          {player.displayName}
                        </Link>
                      ) : (
                        <span
                          className={`truncate text-sm font-medium ${
                            isSelf ? "text-[var(--accent)]" : "text-[var(--text)]"
                          }`}
                        >
                          {player.displayName}
                        </span>
                      )}
                      <PlayerBadge badge={player.badge} variant="compact" />
                      {isSelf ? (
                        <span className="rounded border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                          You
                        </span>
                      ) : null}
                      {player.isHost ? (
                        <span className="rounded border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                          HOST
                        </span>
                      ) : null}
                      {player.isGuest ? (
                        <span className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
                          Guest
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {player.role === "bot" ? (
                      <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--muted)]">
                        Bot Enabled
                      </span>
                    ) : player.role === "spectator" ? (
                      <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--muted)]">
                        Spectator
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#22c55e]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" aria-hidden="true" />
                        Ready
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="flex flex-col justify-between gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-sm font-semibold text-[var(--text)]">
            Host Match Settings
          </h2>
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
                    {DIFFICULTY_OPTIONS.map((tier) => {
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
