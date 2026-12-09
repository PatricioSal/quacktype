"use client";

import type { PlayerBadge as PlayerBadgeKind } from "@typing-game/shared";

export interface PlayerBadgeProps {
  badge?: PlayerBadgeKind | null;
  variant?: "pill" | "compact";
  className?: string;
}

/**
 * Displays a Supporter (gold star) or Donor (heart) recognition badge.
 */
export function PlayerBadge({
  badge,
  variant = "compact",
  className = "",
}: PlayerBadgeProps) {
  if (!badge) {
    return null;
  }

  const isSupporter = badge === "supporter";
  const label = isSupporter ? "Supporter" : "Donor";
  const title = isSupporter ? "QuackType Supporter" : "QuackType Donor";

  const icon = isSupporter ? (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={variant === "pill" ? "h-3 w-3" : "h-3.5 w-3.5"}
      aria-hidden="true"
    >
      <path d="M12 2.5l2.85 5.77 6.37.93-4.61 4.49 1.09 6.35L12 17.04l-5.7 3 1.09-6.35-4.61-4.49 6.37-.93L12 2.5z" />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={variant === "pill" ? "h-3 w-3" : "h-3.5 w-3.5"}
      aria-hidden="true"
    >
      <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
    </svg>
  );

  if (variant === "pill") {
    return (
      <span
        data-testid={`player-badge-${badge}`}
        title={title}
        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
          isSupporter
            ? "border-amber-400/50 bg-amber-400/15 text-amber-300"
            : "border-rose-400/45 bg-rose-400/15 text-rose-300"
        } ${className}`}
      >
        {icon}
        <span>{label}</span>
      </span>
    );
  }

  return (
    <span
      data-testid={`player-badge-${badge}`}
      role="img"
      aria-label={title}
      title={title}
      className={`inline-flex shrink-0 items-center justify-center rounded-full border p-0.5 ${
        isSupporter
          ? "border-amber-400/50 bg-amber-400/15 text-amber-300"
          : "border-rose-400/45 bg-rose-400/15 text-rose-300"
      } ${className}`}
    >
      {icon}
    </span>
  );
}
