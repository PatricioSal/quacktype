"use client";

import {
  MAX_PLAYERS,
  getDeterministicDuck,
  resolveDuckCosmetics,
  type DuckCosmetics,
  type DuckTrail,
  type RoomPlayerState,
} from "@typing-game/shared";
import { formatAccuracy, formatWpm } from "@/lib/format";
import { DuckAvatar } from "./DuckAvatar";
import { PlayerBadge } from "./PlayerBadge";

export interface RaceTrackProps {
  players: readonly RoomPlayerState[];
  selfPlayerId?: string;
  totalWords: number;
  promptLength?: number;
  position?: "top" | "right";
}

const RIVAL_TRACK_COLORS = [
  "#a78bfa",
  "#2dd4bf",
  "#facc15",
  "#fb7185",
] as const;

export function getPlayerDuck(player: RoomPlayerState): DuckCosmetics {
  if (player.role === "bot") {
    return {
      finish: "cyber-duck",
      accessory: "none",
      trail: "minimal-line",
    };
  }
  return player.duck
    ? resolveDuckCosmetics(player.duck)
    : getDeterministicDuck(player.playerId);
}

/**
 * Deterministic accent color for a rival player so RaceTrack bars and inline
 * prompt cursors share a consistent visual identity.
 */
export function getRivalColor(
  players: readonly RoomPlayerState[],
  playerId: string,
  selfPlayerId?: string,
): string {
  if (playerId === selfPlayerId) {
    return "var(--accent)";
  }
  const rivals = players.filter(
    (player) => player.role !== "spectator" && player.playerId !== selfPlayerId,
  );
  const idx = rivals.findIndex((player) => player.playerId === playerId);
  const paletteIndex = idx >= 0 ? idx % RIVAL_TRACK_COLORS.length : 0;
  return RIVAL_TRACK_COLORS[paletteIndex] ?? RIVAL_TRACK_COLORS[0];
}

export function computeRacerProgressPercent(
  player: RoomPlayerState,
  totalWords: number,
  promptLength?: number,
): number {
  if (player.status === "finished") {
    return 100;
  }
  if (promptLength && promptLength > 0 && player.charIndex > 0) {
    return Math.min(99, Math.round((player.charIndex / promptLength) * 100));
  }
  if (totalWords > 0 && player.completedWords > 0) {
    return Math.min(99, Math.round((player.completedWords / totalWords) * 100));
  }
  return 0;
}

function sortRacersByStandings(
  racers: readonly RoomPlayerState[],
): RoomPlayerState[] {
  return [...racers].sort((a, b) => {
    if (a.placement !== null && b.placement !== null) {
      return a.placement - b.placement;
    }
    if (a.placement !== null) return -1;
    if (b.placement !== null) return 1;
    if (b.charIndex !== a.charIndex) {
      return b.charIndex - a.charIndex;
    }
    return b.wpmTenths - a.wpmTenths;
  });
}

function formatOrdinal(rank: number): string {
  switch (rank) {
    case 1:
      return "1st";
    case 2:
      return "2nd";
    case 3:
      return "3rd";
    default:
      return `${rank}th`;
  }
}

export function getTrailBarBackground(
  trail: DuckTrail,
  fallbackColor: string,
): string {
  switch (trail) {
    case "gold-stardust":
      return "linear-gradient(90deg, #f59e0b, #fde047)";
    case "subtle-ripple":
      return "linear-gradient(90deg, #0891b2, #67e8f9)";
    case "sparks":
      return "linear-gradient(90deg, #d97706, #fbbf24)";
    default:
      return fallbackColor;
  }
}

export function TrailGlyph({
  trail,
  className = "",
}: {
  trail: DuckTrail;
  className?: string;
}) {
  if (trail === "minimal-line") {
    return null;
  }

  if (trail === "subtle-ripple") {
    return (
      <svg
        width="14"
        height="12"
        viewBox="0 0 14 12"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 text-cyan-300 ${className}`}
      >
        <path
          d="M1 4c1.2-1.2 2.4-1.2 3.6 0s2.4 1.2 3.6 0 2.4-1.2 3.6 0"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <path
          d="M2.2 8.5c1.1-1 2.2-1 3.3 0s2.2 1 3.3 0 2.2-1 3.3 0"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
          opacity="0.7"
        />
      </svg>
    );
  }

  if (trail === "sparks") {
    return (
      <svg
        width="14"
        height="12"
        viewBox="0 0 14 12"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 text-amber-300 ${className}`}
      >
        <path
          d="M8.5 1.5L4.5 6.5h3L6 10.5l4.5-5h-3l1-4z"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // "gold-stardust" (Supporter)
  return (
    <svg
      width="14"
      height="12"
      viewBox="0 0 14 12"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 text-amber-300 ${className}`}
    >
      <path
        d="M5.5 1.5l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1 1-2.5z"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <circle cx="11" cy="3" r="1" fill="currentColor" opacity="0.8" />
      <circle cx="10.5" cy="9.5" r="0.9" fill="currentColor" opacity="0.65" />
    </svg>
  );
}

export function DuckTrailEffect({
  trail,
  progressPercent,
  testId = "duck-trail-effect",
}: {
  trail: DuckTrail;
  progressPercent: number;
  testId?: string;
}) {
  if (trail === "minimal-line" || progressPercent <= 1) {
    return null;
  }

  const offset = trail === "gold-stardust" ? 8 : 7;

  return (
    <span
      data-testid={testId}
      data-duck-trail={trail}
      aria-hidden="true"
      className="pointer-events-none absolute top-1/2 flex -translate-y-1/2 items-center"
      style={{
        left: `${Math.max(1, progressPercent - offset)}%`,
      }}
    >
      <TrailGlyph trail={trail} />
    </span>
  );
}

/**
 * Shared bottom 4-duck sprint rail rendered under the typing passage in Widescreen Split mode.
 */
export function SharedDuckSprintRail({
  players,
  selfPlayerId,
  totalWords,
  promptLength,
}: Omit<RaceTrackProps, "position">) {
  const racers = players
    .filter((player) => player.role !== "spectator")
    .slice(0, MAX_PLAYERS);

  if (racers.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="shared-sprint-rail"
      aria-label="Live duck sprint rail"
      className="relative rounded-xl border border-[var(--border)] bg-[var(--surface)]/75 px-4 pb-4 pt-9"
    >
      <div className="relative flex items-center">
        <div className="h-1.5 w-full rounded-full bg-[var(--border)]/80" />
        <span
          aria-hidden="true"
          title="Finish line"
          className="ml-2 shrink-0 text-[var(--muted)]"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-4 w-4"
            aria-hidden="true"
          >
            <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
            <line x1="4" y1="22" x2="4" y2="15" />
          </svg>
        </span>

        {racers.map((player) => {
          const isSelf = player.playerId === selfPlayerId;
          const progress = computeRacerProgressPercent(
            player,
            totalWords,
            promptLength,
          );
          const duck = getPlayerDuck(player);
          const color =
            player.status === "dnf"
              ? "var(--error)"
              : getRivalColor(players, player.playerId, selfPlayerId);
          const leftPct = Math.min(94, Math.max(4, progress * 0.94));

          return (
            <div key={player.playerId}>
              <DuckTrailEffect trail={duck.trail} progressPercent={leftPct} />
              <div
                className="pointer-events-none absolute -top-7 flex -translate-x-1/2 flex-col items-center transition-[left] duration-200 ease-out"
                style={{ left: `${leftPct}%` }}
              >
                <span
                  className="mb-0.5 rounded-full border px-1.5 py-0.5 font-mono text-[9px] font-semibold tabular-nums leading-none"
                  style={{
                    borderColor: color,
                    backgroundColor: "var(--surface)",
                    color: isSelf ? "var(--accent)" : "var(--text)",
                  }}
                >
                  {progress}%
                </span>
                <DuckAvatar duck={duck} size={26} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * QuackType live multiplayer race track supporting both:
 * - `position="right"`: Live Leaderboard sidebar cards (Mockup 04)
 * - `position="top"`: 4-lane horizontal telemetry track with 25/50/75/Finish markers (Mockup 05)
 */
export function RaceTrack({
  players,
  selfPlayerId,
  totalWords,
  promptLength,
  position = "top",
}: RaceTrackProps) {
  const racers = sortRacersByStandings(
    players.filter((player) => player.role !== "spectator").slice(0, MAX_PLAYERS),
  );

  if (position === "right") {
    return (
      <section
        aria-label="Live race track"
        data-testid="race-track"
        data-track-position="right"
        className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
            Live Leaderboard
          </h2>
          <span className="font-mono text-xs tabular-nums text-[var(--muted)]">
            {racers.length} / {MAX_PLAYERS} Racers
          </span>
        </div>

        {racers.length === 0 ? (
          <p className="text-xs text-[var(--muted)]">Waiting for racers…</p>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {racers.map((player, index) => {
              const isSelf = player.playerId === selfPlayerId;
              const progressPercent = computeRacerProgressPercent(
                player,
                totalWords,
                promptLength,
              );
              const rank = player.placement ?? index + 1;
              const barColor =
                player.status === "dnf"
                  ? "var(--error)"
                  : isSelf
                    ? "var(--accent-secondary)"
                    : getRivalColor(players, player.playerId, selfPlayerId);

              return (
                <li
                  key={player.playerId}
                  data-racer-id={player.playerId}
                  className={`flex flex-col gap-2 rounded-xl border p-3 transition-colors ${
                    isSelf
                      ? "border-[var(--accent)]/60 bg-[var(--surface-alt)]/70"
                      : "border-[var(--border)] bg-[var(--surface-alt)]/30"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <DuckAvatar duck={getPlayerDuck(player)} size={28} framed />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`font-mono text-xs font-bold tabular-nums ${
                              isSelf
                                ? "text-[var(--accent)]"
                                : "text-[var(--muted)]"
                            }`}
                          >
                            #{rank}
                          </span>
                          {player.role === "bot" ? (
                            <span className="rounded border border-[var(--border)] bg-[var(--surface)] px-1 py-0.5 text-[9px] font-medium text-[var(--muted)]">
                              Bot
                            </span>
                          ) : null}
                          {player.status === "dnf" ? (
                            <span className="rounded border border-[var(--error)]/40 bg-[var(--error)]/10 px-1 py-0.5 text-[9px] font-semibold text-[var(--error)]">
                              DNF
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <p
                            className={`truncate text-xs font-semibold ${
                              isSelf ? "text-[var(--text)]" : "text-[var(--text)]"
                            }`}
                          >
                            {isSelf ? "You" : player.displayName}
                          </p>
                          <PlayerBadge badge={player.badge} variant="compact" />
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-right tabular-nums">
                      <div className="text-sm font-bold text-[var(--text)]">
                        {formatWpm(player.wpmTenths)}{" "}
                        <span className="text-[10px] font-medium text-[var(--muted)]">
                          WPM
                        </span>
                      </div>
                      <div className="text-[10px] text-[var(--muted)]">
                        {formatAccuracy(player.accuracyBps)} ACC
                      </div>
                    </div>
                  </div>

                  <div
                    role="progressbar"
                    aria-label={`${player.displayName} progress`}
                    aria-valuenow={progressPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]/75"
                  >
                    <div
                      className="h-full rounded-full transition-all duration-200 ease-out"
                      style={{
                        width: `${progressPercent}%`,
                        backgroundColor: barColor,
                      }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label="Live race track"
      data-testid="race-track"
      data-track-position="top"
      className="relative flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--muted)]">
        <span className="font-semibold uppercase tracking-wider">
          Race Track · {racers.length} / {MAX_PLAYERS}
        </span>
        <div className="hidden items-center gap-8 font-mono text-[10px] sm:flex">
          <span>25%</span>
          <span>50%</span>
          <span>75%</span>
          <span>Finish</span>
        </div>
      </div>

      {racers.length === 0 ? (
        <p className="text-xs text-[var(--muted)]">Waiting for racers…</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {racers.map((player, index) => {
            const isSelf = player.playerId === selfPlayerId;
            const progressPercent = computeRacerProgressPercent(
              player,
              totalWords,
              promptLength,
            );
            const rankLabel = formatOrdinal(player.placement ?? index + 1);
            const playerDuck = getPlayerDuck(player);
            const barColor =
              player.status === "dnf"
                ? "var(--error)"
                : getTrailBarBackground(
                    playerDuck.trail,
                    isSelf
                      ? "var(--accent-secondary)"
                      : getRivalColor(players, player.playerId, selfPlayerId),
                  );
            const duckLeftPct = Math.min(98, Math.max(2, progressPercent));

            return (
              <li
                key={player.playerId}
                data-racer-id={player.playerId}
                className="flex flex-col gap-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                        isSelf
                          ? "border-[var(--accent-secondary)]/50 bg-[var(--accent-secondary)]/10 text-[var(--text)]"
                          : "border-[var(--border)] bg-[var(--surface-alt)] text-[var(--muted)]"
                      }`}
                    >
                      <span className="font-semibold">{rankLabel}</span>
                      <span>·</span>
                      <span
                        className={`truncate ${
                          isSelf ? "font-semibold text-[var(--accent)]" : "text-[var(--text)]"
                        }`}
                      >
                        {player.displayName}
                      </span>
                      <PlayerBadge badge={player.badge} variant="compact" />
                      <span>·</span>
                      <span className="tabular-nums">
                        {formatWpm(player.wpmTenths)} WPM
                      </span>
                    </span>
                    {isSelf ? (
                      <span className="rounded border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                        You
                      </span>
                    ) : null}
                    {player.role === "bot" ? (
                      <span className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted)]">
                        Bot
                      </span>
                    ) : null}
                    {player.isHost ? (
                      <span className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text)]">
                        Host
                      </span>
                    ) : null}
                    {player.status === "reconnecting" ? (
                      <span className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted)]">
                        Reconnecting
                      </span>
                    ) : null}
                    {player.status === "dnf" ? (
                      <span className="rounded border border-[var(--error)]/40 bg-[var(--error)]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--error)]">
                        DNF
                      </span>
                    ) : null}
                    {player.placement !== null ? (
                      <span className="rounded border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--accent)]">
                        #{player.placement}
                      </span>
                    ) : null}
                  </div>

                  <span className="text-xs font-medium tabular-nums text-[var(--muted)]">
                    {progressPercent}%
                  </span>
                </div>

                <div className="relative flex items-center pt-1">
                  <div
                    role="progressbar"
                    aria-label={`${player.displayName} progress`}
                    aria-valuenow={progressPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]/75"
                  >
                    <div
                      className="h-full rounded-full transition-all duration-200 ease-out"
                      style={{
                        width: `${progressPercent}%`,
                        background: barColor,
                      }}
                    />
                  </div>
                  <DuckTrailEffect
                    trail={playerDuck.trail}
                    progressPercent={duckLeftPct}
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-2.5 -translate-x-1/2 transition-[left] duration-200 ease-out"
                    style={{ left: `${duckLeftPct}%` }}
                  >
                    <DuckAvatar duck={playerDuck} size={24} />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
