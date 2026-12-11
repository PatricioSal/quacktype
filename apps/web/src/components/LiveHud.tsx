"use client";

import {
  DEFAULT_DUCK_COSMETICS,
  type DuckCosmetics,
  type LayoutConfig,
} from "@typing-game/shared";
import { DuckAvatar } from "./DuckAvatar";

export interface LiveHudProps {
  wpm: number;
  accuracyPercent: number;
  progressPercent: number;
  elapsedSec: number;
  showWpm: boolean;
  showAccuracy: boolean;
  density: LayoutConfig["hudDensity"];
  duck?: DuckCosmetics;
  showDuckTrack?: boolean;
}

function formatClockSeconds(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

/**
 * QuackType live telemetry pill and slim Pond-Teal-to-Duck-Gold progress track
 * with optional live duck rider above the typing prompt.
 */
export function LiveHud({
  wpm,
  accuracyPercent,
  progressPercent,
  elapsedSec,
  showWpm,
  showAccuracy,
  density,
  duck = DEFAULT_DUCK_COSMETICS,
  showDuckTrack = true,
}: LiveHudProps) {
  const safeProgress = Math.min(100, Math.max(0, Math.round(progressPercent)));
  const safeElapsed = Math.max(0, Math.floor(elapsedSec));
  const safeWpm = Number.isFinite(wpm) ? Math.max(0, wpm) : 0;
  const safeAccuracy = Number.isFinite(accuracyPercent)
    ? Math.min(100, Math.max(0, accuracyPercent))
    : 100;

  const formattedWpm =
    density === "detailed" ? safeWpm.toFixed(1) : Math.round(safeWpm).toString();
  const formattedAccuracy =
    density === "detailed"
      ? `${safeAccuracy.toFixed(1)}%`
      : `${Math.round(safeAccuracy)}%`;

  const metricTextSize =
    density === "compact"
      ? "text-xl"
      : density === "detailed"
        ? "text-2xl"
        : "text-[22px]";

  const trailFillStyle =
    duck.trail === "subtle-ripple"
      ? "bg-gradient-to-r from-[var(--accent-secondary)] via-[#38bdf8] to-[var(--accent)]"
      : duck.trail === "sparks"
        ? "bg-gradient-to-r from-[var(--accent-secondary)] via-[var(--accent)] to-[#fb923c]"
        : "bg-gradient-to-r from-[var(--accent-secondary)] to-[var(--accent)]";

  return (
    <section
      aria-label="Live sprint telemetry"
      data-testid="live-hud"
      data-hud-density={density}
      className="flex flex-col items-center gap-4"
    >
      <div className="inline-flex max-w-full flex-wrap items-center justify-center gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 shadow-sm sm:gap-8 sm:px-6 sm:py-3">
        {showWpm ? (
          <div
            data-testid="hud-wpm"
            className="flex flex-col items-center gap-0.5"
          >
            <span
              className={`${metricTextSize} font-bold tabular-nums leading-none tracking-tight text-[var(--text)]`}
            >
              {formattedWpm}
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
              WPM
            </span>
          </div>
        ) : null}

        {showAccuracy ? (
          <div
            data-testid="hud-accuracy"
            className="flex flex-col items-center gap-0.5"
          >
            <span
              className={`${metricTextSize} font-bold tabular-nums leading-none tracking-tight text-[var(--accent-secondary)]`}
            >
              {formattedAccuracy}
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
              ACC
            </span>
          </div>
        ) : null}

        <div
          data-testid="hud-elapsed"
          data-elapsed-sec={safeElapsed}
          className="flex flex-col items-center gap-0.5"
        >
          <span
            className={`${metricTextSize} font-bold tabular-nums leading-none tracking-tight text-[var(--accent)]`}
          >
            {formatClockSeconds(safeElapsed)}
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            TIME
          </span>
        </div>
      </div>

      <div className="flex w-full items-center gap-3">
        <div className="relative flex-1 pt-5">
          {showDuckTrack ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 -translate-x-1/2 transition-[left] duration-150 ease-out"
              style={{ left: `${Math.min(98, Math.max(2, safeProgress))}%` }}
            >
              <DuckAvatar duck={duck} size={28} />
            </div>
          ) : null}

          <div
            role="progressbar"
            aria-label="Sprint progress"
            aria-valuenow={safeProgress}
            aria-valuemin={0}
            aria-valuemax={100}
            className={`w-full overflow-hidden rounded-full bg-[var(--border)]/75 ${
              density === "detailed" ? "h-2" : "h-1.5"
            }`}
          >
            <div
              className={`h-full rounded-full transition-[width] duration-150 ease-out ${trailFillStyle}`}
              style={{ width: `${safeProgress}%` }}
            />
          </div>
        </div>

        <span className="min-w-[2.5rem] pt-5 text-right text-xs font-medium tabular-nums text-[var(--muted)]">
          {safeProgress}%
        </span>
      </div>
    </section>
  );
}
