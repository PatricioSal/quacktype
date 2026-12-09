"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  MAX_PLAUSIBLE_WPM_TENTHS,
  resolveDuckCosmetics,
  type CompletedSprint,
  type LayoutConfig,
  type RoomPlayerState,
  type RoomSnapshot,
} from "@typing-game/shared";
import {
  formatAccuracy,
  formatDurationSeconds,
  formatWpm,
} from "@/lib/format";
import { DUCK_LOCKER_PRESETS, DuckAvatar } from "./DuckAvatar";
import { useOptionalPreferences } from "./PreferencesProvider";
import { getPlayerDuck } from "./RaceTrack";
import { WpmSparkline } from "./WpmSparkline";

export interface MultiplayerPodiumProps {
  room: RoomSnapshot;
  results: readonly RoomPlayerState[];
  isRanked: boolean;
  podiumEndsAt: number | null;
  selfPlayer: RoomPlayerState | null;
  completedSprint: CompletedSprint | null;
  sparklinePosition: LayoutConfig["sparklinePosition"];
  isGuestUser: boolean;
  onRematch: () => void;
  onFindNewMatch: () => void;
  onLeave?: () => void;
  isFindingNewMatch?: boolean;
  findMatchError?: string | null;
}

function formatPlacement(
  placement: number | null,
  status: RoomPlayerState["status"],
): string {
  if (status === "dnf" || placement === null) {
    return "DNF";
  }
  switch (placement) {
    case 1:
      return "1st";
    case 2:
      return "2nd";
    case 3:
      return "3rd";
    default:
      return `${placement}th`;
  }
}

function sortResults(results: readonly RoomPlayerState[]): RoomPlayerState[] {
  return [...results].sort((a, b) => {
    if (a.placement !== null && b.placement !== null) {
      return a.placement - b.placement;
    }
    if (a.placement !== null) {
      return -1;
    }
    if (b.placement !== null) {
      return 1;
    }
    return b.wpmTenths - a.wpmTenths;
  });
}

function computeRemainingSeconds(podiumEndsAt: number | null): number {
  if (podiumEndsAt === null) {
    return 0;
  }
  return Math.max(0, Math.ceil((podiumEndsAt - Date.now()) / 1000));
}

/**
 * Post-race multiplayer podium displaying ranked placements, personal WPM sparkline,
 * private rematch or public podium countdown + Find New Match, and guest leaderboard CTA.
 */
export function MultiplayerPodium({
  room,
  results,
  isRanked,
  podiumEndsAt,
  selfPlayer,
  completedSprint,
  sparklinePosition,
  isGuestUser,
  onRematch,
  onFindNewMatch,
  onLeave,
  isFindingNewMatch = false,
  findMatchError = null,
}: MultiplayerPodiumProps) {
  const [podiumSeconds, setPodiumSeconds] = useState<number>(() =>
    computeRemainingSeconds(podiumEndsAt),
  );

  useEffect(() => {
    if (room.visibility !== "public" || podiumEndsAt === null) {
      setPodiumSeconds(0);
      return;
    }

    setPodiumSeconds(computeRemainingSeconds(podiumEndsAt));
    const timer = setInterval(() => {
      setPodiumSeconds(computeRemainingSeconds(podiumEndsAt));
    }, 1000);

    return () => {
      clearInterval(timer);
    };
  }, [room.visibility, podiumEndsAt]);

  const prefs = useOptionalPreferences();
  const equippedDuck = resolveDuckCosmetics(prefs?.visual.duck);
  const quickLockerPresets = DUCK_LOCKER_PRESETS.slice(0, 4);

  const sorted = sortResults(results);
  const podiumOrder = [
    sorted[1] ? { player: sorted[1], place: 2 as const } : null,
    sorted[0] ? { player: sorted[0], place: 1 as const } : null,
    sorted[2] ? { player: sorted[2], place: 3 as const } : null,
  ].filter(Boolean) as Array<{ player: RoomPlayerState; place: 1 | 2 | 3 }>;

  const showSparkline =
    completedSprint !== null && sparklinePosition !== "hidden";
  const isHost = Boolean(selfPlayer?.isHost);

  return (
    <section
      aria-label="Race podium"
      data-testid="multiplayer-podium"
      data-sparkline-position={sparklinePosition}
      className="flex flex-col gap-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-[var(--text)]">
            Post-Race Multiplayer Podium
          </h2>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            Room #{room.roomCode} ·{" "}
            <span className="capitalize">{room.difficulty}</span> · Strict Word
            Lock
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
              isRanked
                ? "border-[var(--accent)]/40 bg-[var(--accent)]/10 text-[var(--accent)]"
                : "border-[var(--border)] bg-[var(--surface-alt)] text-[var(--muted)]"
            }`}
          >
            {isRanked ? "Ranked Match" : "Unranked Match"}
          </span>

          {room.visibility === "public" && podiumEndsAt !== null ? (
            <span
              data-testid="podium-countdown"
              className="rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-0.5 text-xs font-medium tabular-nums text-[var(--text)]"
            >
              {podiumSeconds > 0
                ? `Next match in ${podiumSeconds}s`
                : "Next match starting soon…"}
            </span>
          ) : null}
        </div>
      </div>

      {/* Top-3 Visual Duck Podium Stage (Mockup 07) */}
      {podiumOrder.length > 0 ? (
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
          {podiumOrder.map(({ player, place }) => {
            const isFirst = place === 1;
            const isSecond = place === 2;
            const isSelf = player.playerId === room.selfPlayerId;
            const topAccent = isFirst
              ? "border-t-2 border-t-[#facc15]"
              : isSecond
                ? "border-t-2 border-t-[#94a3b8]"
                : "border-t-2 border-t-[#d97706]";
            return (
              <div
                key={`stage-${player.playerId}`}
                className={`flex flex-col items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-alt)]/45 p-4 text-center ${topAccent} ${
                  isFirst ? "sm:pb-6 sm:pt-5" : ""
                } ${isSelf ? "ring-1 ring-[var(--accent)]/40" : ""}`}
              >
                <DuckAvatar duck={getPlayerDuck(player)} size={isFirst ? 56 : 46} />
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    isFirst
                      ? "bg-[#facc15] text-[#0b0d11]"
                      : "border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
                  }`}
                >
                  {formatPlacement(place, player.status)}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--text)]">
                    {isSelf ? "You" : player.displayName}
                  </p>
                  <p className="text-xs tabular-nums text-[var(--muted)]">
                    {formatWpm(player.wpmTenths)} WPM ·{" "}
                    {formatAccuracy(player.accuracyBps)} Acc
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      <div className="flex flex-col gap-6">
        <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border)] bg-[var(--surface-alt)]/60 text-[11px] uppercase tracking-wider text-[var(--muted)]">
              <tr>
                <th className="px-3.5 py-2.5 font-medium">Place</th>
                <th className="px-3.5 py-2.5 font-medium">Racer</th>
                <th className="px-3.5 py-2.5 font-medium">WPM</th>
                <th className="px-3.5 py-2.5 font-medium">Accuracy</th>
                <th className="px-3.5 py-2.5 font-medium">Time</th>
                <th className="px-3.5 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {sorted.map((player) => {
                const isSelf = player.playerId === room.selfPlayerId;
                const placeLabel = formatPlacement(
                  player.placement,
                  player.status,
                );
                return (
                  <tr
                    key={player.playerId}
                    className={
                      isSelf ? "bg-[var(--accent)]/5" : "bg-transparent"
                    }
                  >
                    <td className="px-3.5 py-3 font-semibold tabular-nums text-[var(--text)]">
                      {placeLabel}
                    </td>
                    <td className="px-3.5 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`font-medium ${
                            isSelf
                              ? "text-[var(--accent)]"
                              : "text-[var(--text)]"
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
                          <span className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
                            Bot
                          </span>
                        ) : null}
                        {player.isHost ? (
                          <span className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-0.5 text-[10px] text-[var(--text)]">
                            Host
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3.5 py-3 font-semibold tabular-nums text-[var(--accent)]">
                      {formatWpm(player.wpmTenths)}
                    </td>
                    <td className="px-3.5 py-3 tabular-nums text-[var(--text)]">
                      {formatAccuracy(player.accuracyBps)}
                    </td>
                    <td className="px-3.5 py-3 tabular-nums text-[var(--muted)]">
                      {player.durationMs !== null
                        ? formatDurationSeconds(player.durationMs)
                        : "—"}
                    </td>
                    <td className="px-3.5 py-3">
                      <span
                        className={
                          player.status === "dnf" ||
                          (player.status === "finished" &&
                            player.wpmTenths > MAX_PLAUSIBLE_WPM_TENTHS)
                            ? "font-medium text-[var(--error)]"
                            : "text-[var(--muted)]"
                        }
                      >
                        {player.status === "dnf"
                          ? "DNF"
                          : player.wpmTenths > MAX_PLAUSIBLE_WPM_TENTHS
                            ? "Flagged (implausible)"
                            : "Finished"}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {showSparkline || prefs ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            {showSparkline ? (
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-alt)]/35 p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text)]">
                    WPM Speed Sparkline
                  </span>
                  <span className="text-[11px] text-[var(--muted)]">
                    1s intervals
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                    <div className="font-semibold tabular-nums text-[var(--text)]">
                      {formatWpm(completedSprint.metrics.wpmTenths)} WPM
                    </div>
                    <div className="text-[10px] text-[var(--muted)]">Net</div>
                  </div>
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                    <div className="font-semibold tabular-nums text-[var(--accent-secondary)]">
                      {formatAccuracy(completedSprint.metrics.accuracyBps)}
                    </div>
                    <div className="text-[10px] text-[var(--muted)]">
                      Accuracy
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                    <div className="font-semibold tabular-nums text-[var(--text)]">
                      {completedSprint.correctedErrors +
                        completedSprint.uncorrectedErrors}
                    </div>
                    <div className="text-[10px] text-[var(--muted)]">
                      Errors
                    </div>
                  </div>
                </div>
                <WpmSparkline buckets={completedSprint.buckets} />
              </div>
            ) : null}

            {prefs ? (
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-alt)]/35 p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text)]">
                    Duck Locker
                  </span>
                  <Link
                    href="/settings"
                    className="text-[11px] font-medium text-[var(--accent)] hover:underline"
                  >
                    Customize →
                  </Link>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {quickLockerPresets.map((preset) => {
                    const isEquipped =
                      equippedDuck.finish === preset.finish &&
                      equippedDuck.accessory === preset.accessory;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          prefs.updateVisual({
                            duck: {
                              finish: preset.finish,
                              accessory: preset.accessory,
                              trail: preset.trail,
                            },
                          })
                        }
                        className={`relative flex flex-col items-center gap-1 rounded-lg border p-2.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                          isEquipped
                            ? "border-[var(--accent)] bg-[var(--surface)]"
                            : "border-[var(--border)] bg-[var(--surface)]/60 hover:border-[var(--accent)]/50"
                        }`}
                      >
                        <DuckAvatar
                          finish={preset.finish}
                          accessory={preset.accessory}
                          size={34}
                        />
                        <span className="text-xs font-semibold text-[var(--text)]">
                          {preset.label}
                        </span>
                        <span className="text-[10px] text-[var(--muted)]">
                          {preset.subtitle}
                          {isEquipped ? " · Equipped" : ""}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {isGuestUser ? (
        <div
          role="note"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--accent)]/25 bg-[var(--accent)]/5 px-4 py-2.5 text-xs text-[var(--muted)]"
        >
          <span>
            Sign in to save your Personal Best to the Global Leaderboard
          </span>
          <Link
            href="/profile"
            className="inline-flex shrink-0 items-center rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1.5 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            Sign in
          </Link>
        </div>
      ) : null}

      {findMatchError ? (
        <p
          role="alert"
          className="rounded-lg border border-[var(--error)]/40 bg-[var(--error)]/10 px-3 py-2 text-xs text-[var(--error)]"
        >
          {findMatchError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
        {room.visibility === "private" ? (
          <>
            <div className="flex items-center gap-3">
              {isHost ? (
                <button
                  type="button"
                  onClick={onRematch}
                  className="inline-flex items-center rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  Rematch
                </button>
              ) : (
                <span className="text-xs text-[var(--muted)]">
                  Waiting for the host to start a rematch…
                </span>
              )}
            </div>
            <Link
              href="/multiplayer"
              onClick={onLeave}
              className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Back to Lobby
            </Link>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={isFindingNewMatch}
              onClick={onFindNewMatch}
              className="inline-flex items-center rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              {isFindingNewMatch ? "Finding Match…" : "Find New Match"}
            </button>
            <Link
              href="/multiplayer"
              onClick={onLeave}
              className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Leave
            </Link>
          </>
        )}
      </div>
    </section>
  );
}
