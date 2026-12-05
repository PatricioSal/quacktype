"use client";

import type { LayoutConfig } from "@typing-game/shared";

export interface LiveHudProps {
  wpm: number;
  accuracyPercent: number;
  progressPercent: number;
  elapsedSec: number;
  showWpm: boolean;
  showAccuracy: boolean;
  density: LayoutConfig["hudDensity"];
}

/**
 * Minimalist live telemetry strip rendered above the typing prompt.
 * Adapts spacing and metric detail to `LayoutConfig['hudDensity']`.
 */
export function LiveHud({
  wpm,
  accuracyPercent,
  progressPercent,
  elapsedSec,
  showWpm,
  showAccuracy,
  density,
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

  const containerGap =
    density === "compact"
      ? "gap-2"
      : density === "detailed"
        ? "gap-3.5"
        : "gap-2.5";

  const metricTextSize =
    density === "compact"
      ? "text-lg"
      : density === "detailed"
        ? "text-2xl"
        : "text-xl";

  return (
    <section
      aria-label="Live sprint telemetry"
      data-testid="live-hud"
      data-hud-density={density}
      className={`flex flex-col ${containerGap}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div
          className={`flex flex-wrap items-baseline ${
            density === "compact" ? "gap-5" : "gap-7"
          }`}
        >
          {showWpm ? (
            <div
              data-testid="hud-wpm"
              className="flex items-baseline gap-2"
            >
              <span
                className={`${metricTextSize} font-semibold tabular-nums tracking-tight text-[var(--accent)]`}
              >
                {formattedWpm}
              </span>
              <span className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
                WPM
              </span>
            </div>
          ) : null}

          {showAccuracy ? (
            <div
              data-testid="hud-accuracy"
              className="flex items-baseline gap-2"
            >
              <span
                className={`${metricTextSize} font-semibold tabular-nums tracking-tight text-[var(--text)]`}
              >
                {formattedAccuracy}
              </span>
              <span className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
                Acc
              </span>
            </div>
          ) : null}

          <div
            data-testid="hud-elapsed"
            data-elapsed-sec={safeElapsed}
            className="flex items-baseline gap-2"
          >
            <span
              className={`${metricTextSize} font-semibold tabular-nums tracking-tight text-[var(--text)]`}
            >
              {safeElapsed}s
            </span>
            <span className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
              Time
            </span>
          </div>
        </div>

        {density !== "compact" ? (
          <div className="flex items-baseline gap-1.5 text-xs tabular-nums text-[var(--muted)]">
            <span>Progress</span>
            <span className="font-medium text-[var(--text)]">
              {safeProgress}%
            </span>
          </div>
        ) : null}
      </div>

      <div
        role="progressbar"
        aria-label="Sprint progress"
        aria-valuenow={safeProgress}
        aria-valuemin={0}
        aria-valuemax={100}
        className={`w-full overflow-hidden rounded-full bg-[var(--border)]/70 ${
          density === "detailed" ? "h-1.5" : "h-1"
        }`}
      >
        <div
          className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-150 ease-out"
          style={{ width: `${safeProgress}%` }}
        />
      </div>
    </section>
  );
}
