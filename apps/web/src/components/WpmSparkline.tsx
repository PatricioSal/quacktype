"use client";

import { useId, useState } from "react";
import type { WpmBucket } from "@typing-game/shared";

export interface WpmSparklineProps {
  buckets: readonly WpmBucket[];
  className?: string;
}

interface SparklinePoint {
  second: number;
  wpmTenths: number;
  errors: number;
  x: number;
  y: number;
}

const SVG_WIDTH = 320;
const SVG_HEIGHT = 112;
const PAD_TOP = 14;
const PAD_RIGHT = 12;
const PAD_BOTTOM = 18;
const PAD_LEFT = 12;
const PLOT_WIDTH = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_HEIGHT = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;
const BASELINE_Y = PAD_TOP + PLOT_HEIGHT;

function toFiniteNonNeg(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function roundCoord(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Responsive SVG per-second WPM sparkline with area fill, error markers,
 * and keyboard/pointer point inspection.
 */
export function WpmSparkline({ buckets, className = "" }: WpmSparklineProps) {
  const gradientId = useId();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const normalized = buckets.map((bucket, idx) => ({
    second: Number.isFinite(bucket.second)
      ? Math.max(0, Math.floor(bucket.second))
      : idx + 1,
    wpmTenths: toFiniteNonNeg(bucket.wpmTenths),
    errors: toFiniteNonNeg(bucket.errors ?? 0),
  }));

  if (normalized.length === 0) {
    return (
      <div className={`flex flex-col gap-2 ${className}`}>
        <svg
          role="img"
          aria-label="Per-second WPM chart: no data recorded"
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          className="h-28 w-full overflow-visible"
        >
          <path
            data-testid="sparkline-baseline"
            d={`M ${PAD_LEFT} ${BASELINE_Y} L ${PAD_LEFT + PLOT_WIDTH} ${BASELINE_Y}`}
            fill="none"
            stroke="var(--border)"
            strokeWidth={1.5}
            strokeDasharray="4 4"
          />
        </svg>
        <p
          data-testid="sparkline-readout"
          className="text-xs text-[var(--muted)]"
        >
          No per-second telemetry recorded
        </p>
      </div>
    );
  }

  const maxWpmTenths = Math.max(
    0,
    ...normalized.map((bucket) => bucket.wpmTenths),
  );
  const yScaleMax = maxWpmTenths > 0 ? maxWpmTenths * 1.1 : 1;
  const totalErrors = normalized.reduce((sum, bucket) => sum + bucket.errors, 0);
  const finalWpmTenths = normalized[normalized.length - 1]?.wpmTenths ?? 0;

  const points: SparklinePoint[] = normalized.map((bucket, idx) => {
    const x =
      normalized.length === 1
        ? roundCoord(PAD_LEFT + PLOT_WIDTH / 2)
        : roundCoord(PAD_LEFT + (idx / (normalized.length - 1)) * PLOT_WIDTH);
    const ratio = bucket.wpmTenths / yScaleMax;
    const y = roundCoord(BASELINE_Y - ratio * PLOT_HEIGHT);
    return { ...bucket, x, y };
  });

  const linePath =
    points.length === 1
      ? `M ${PAD_LEFT} ${points[0]!.y} L ${PAD_LEFT + PLOT_WIDTH} ${points[0]!.y}`
      : points
          .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${pt.x} ${pt.y}`)
          .join(" ");

  const areaPath =
    points.length === 1
      ? `M ${PAD_LEFT} ${BASELINE_Y} L ${PAD_LEFT} ${points[0]!.y} L ${PAD_LEFT + PLOT_WIDTH} ${points[0]!.y} L ${PAD_LEFT + PLOT_WIDTH} ${BASELINE_Y} Z`
      : `${linePath} L ${points[points.length - 1]!.x} ${BASELINE_Y} L ${points[0]!.x} ${BASELINE_Y} Z`;

  const activePoint =
    activeIndex !== null && activeIndex >= 0 && activeIndex < points.length
      ? points[activeIndex]!
      : null;

  const ariaLabel = `Per-second WPM chart across ${normalized.length} ${
    normalized.length === 1 ? "second" : "seconds"
  }, peak ${(maxWpmTenths / 10).toFixed(1)} WPM, final ${(
    finalWpmTenths / 10
  ).toFixed(1)} WPM, ${totalErrors} ${totalErrors === 1 ? "error" : "errors"}`;

  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
        className="h-28 w-full overflow-visible"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        <line
          x1={PAD_LEFT}
          y1={BASELINE_Y}
          x2={PAD_LEFT + PLOT_WIDTH}
          y2={BASELINE_Y}
          stroke="var(--border)"
          strokeWidth={1}
        />

        <path
          data-testid="sparkline-area"
          d={areaPath}
          fill={`url(#${gradientId})`}
        />

        <path
          data-testid="sparkline-line"
          d={linePath}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {points.map((pt, idx) =>
          pt.errors > 0 ? (
            <circle
              key={`err-${pt.second}-${idx}`}
              data-testid="sparkline-error-dot"
              cx={pt.x}
              cy={pt.y}
              r={3.5}
              fill="var(--error)"
              stroke="var(--surface)"
              strokeWidth={1.5}
              className="pointer-events-none"
            />
          ) : null,
        )}

        {points.map((pt, idx) => {
          const isActive = activeIndex === idx;
          const errorText =
            pt.errors > 0
              ? `, ${pt.errors} ${pt.errors === 1 ? "error" : "errors"}`
              : "";
          return (
            <circle
              key={`pt-${pt.second}-${idx}`}
              data-testid={`sparkline-point-${pt.second}`}
              cx={pt.x}
              cy={pt.y}
              r={6}
              fill={isActive ? "var(--accent)" : "transparent"}
              fillOpacity={isActive ? 0.25 : 0}
              stroke={isActive ? "var(--accent)" : "none"}
              strokeWidth={1.5}
              tabIndex={0}
              role="button"
              aria-label={`Second ${pt.second}: ${(pt.wpmTenths / 10).toFixed(
                1,
              )} WPM${errorText}`}
              onMouseEnter={() => setActiveIndex(idx)}
              onMouseLeave={() => setActiveIndex(null)}
              onFocus={() => setActiveIndex(idx)}
              onBlur={() => setActiveIndex(null)}
              className="cursor-pointer outline-none"
            />
          );
        })}
      </svg>

      <div
        data-testid="sparkline-readout"
        className="flex items-center justify-between text-xs tabular-nums text-[var(--muted)]"
      >
        {activePoint ? (
          <span className="font-medium text-[var(--text)]">
            {activePoint.second}s · {(activePoint.wpmTenths / 10).toFixed(1)}{" "}
            WPM
            {activePoint.errors > 0
              ? ` · ${activePoint.errors} ${
                  activePoint.errors === 1 ? "error" : "errors"
                }`
              : ""}
          </span>
        ) : (
          <span>
            Peak {(maxWpmTenths / 10).toFixed(1)} WPM · {totalErrors}{" "}
            {totalErrors === 1 ? "error" : "errors"}
          </span>
        )}
        <span>{normalized.length}s</span>
      </div>
    </div>
  );
}
