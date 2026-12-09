"use client";

import { MAX_PLAYERS, type RoomPlayerState } from "@typing-game/shared";
import { formatWpm } from "@/lib/format";

export interface RaceTrackProps {
  players: readonly RoomPlayerState[];
  selfPlayerId?: string;
  totalWords: number;
  promptLength?: number;
  position?: "top" | "right";
}

const RIVAL_TRACK_COLORS = [
  "#a78bfa",
  "#fbbf24",
  "#34d399",
  "#f472b6",
] as const;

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

function computeProgressPercent(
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

/**
 * Minimalist live progress track for up to 4 active racers (excluding spectators).
 */
export function RaceTrack({
  players,
  selfPlayerId,
  totalWords,
  promptLength,
  position = "top",
}: RaceTrackProps) {
  const racers = players
    .filter((player) => player.role !== "spectator")
    .slice(0, MAX_PLAYERS);

  return (
    <section
      aria-label="Live race track"
      data-testid="race-track"
      data-track-position={position}
      className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
          Race Track
        </h2>
        <span className="text-xs tabular-nums text-[var(--muted)]">
          {racers.length} / {MAX_PLAYERS}
        </span>
      </div>

      {racers.length === 0 ? (
        <p className="text-xs text-[var(--muted)]">Waiting for racers…</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {racers.map((player) => {
            const isSelf = player.playerId === selfPlayerId;
            const progressPercent = computeProgressPercent(
              player,
              totalWords,
              promptLength,
            );
            const wpmText = `${formatWpm(player.wpmTenths)} WPM`;
            const barColor =
              player.status === "dnf"
                ? "var(--error)"
                : getRivalColor(players, player.playerId, selfPlayerId);

            return (
              <li
                key={player.playerId}
                data-racer-id={player.playerId}
                className="flex flex-col gap-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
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

                  <div className="flex shrink-0 items-center gap-2 tabular-nums">
                    <span className="font-medium text-[var(--text)]">
                      {wpmText}
                    </span>
                    <span className="text-[var(--muted)]">
                      {progressPercent}%
                    </span>
                  </div>
                </div>

                <div
                  role="progressbar"
                  aria-label={`${player.displayName} progress`}
                  aria-valuenow={progressPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]/70"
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
