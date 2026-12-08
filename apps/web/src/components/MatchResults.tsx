"use client";

import Link from "next/link";
import type { Ref } from "react";
import {
  MIN_RANKED_ACCURACY_BPS,
  type CompletedSprint,
  type ComputedMetrics,
  type Difficulty,
  type LayoutConfig,
} from "@typing-game/shared";
import { WpmSparkline } from "./WpmSparkline";

export interface MatchSettlementStatus {
  status: "saving" | "saved" | "error" | "unranked";
  isNewPersonalBest?: boolean;
  isRanked?: boolean;
  flagged?: boolean;
}

export interface MatchResultsProps {
  summary: CompletedSprint;
  sparklinePosition?: LayoutConfig["sparklinePosition"];
  settlement?: MatchSettlementStatus;
  onRestart: () => void;
  onChangeDifficulty: (difficulty: Difficulty) => void;
  ref?: Ref<HTMLElement>;
}

const DIFFICULTY_OPTIONS: readonly { id: Difficulty; label: string }[] = [
  { id: "easy", label: "Easy" },
  { id: "medium", label: "Medium" },
  { id: "hard", label: "Hard" },
];

function formatEligibilityLabel(metrics: ComputedMetrics): string {
  if (metrics.isLeaderboardEligible) {
    return "Ranked Eligible";
  }

  const reasons: string[] = [];
  if (metrics.accuracyBps < MIN_RANKED_ACCURACY_BPS) {
    reasons.push("< 85% accuracy");
  }
  if (!metrics.isPlausible) {
    reasons.push("implausible speed");
  }

  return reasons.length > 0 ? `Unranked (${reasons.join(", ")})` : "Unranked";
}

function getDifficultyLabel(difficulty: Difficulty): string {
  return (
    DIFFICULTY_OPTIONS.find((item) => item.id === difficulty)?.label ??
    difficulty
  );
}

/**
 * Post-match telemetry summary card displaying final WPM/accuracy metrics,
 * error breakdown, top-3 hardest words, responsive SVG sparkline, and next-sprint actions.
 */
export function MatchResults({
  summary,
  sparklinePosition = "bottom",
  settlement,
  onRestart,
  onChangeDifficulty,
  ref,
}: MatchResultsProps) {
  const isSidebar = sparklinePosition === "sidebar";
  const showSparkline = sparklinePosition !== "hidden";
  const topHardestWords = summary.hardestWords.slice(0, 3);

  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-label="Sprint summary"
      data-testid="sprint-summary"
      data-sparkline-position={sparklinePosition}
      className="flex flex-col gap-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 outline-none sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-[var(--text)]">
            Sprint Complete
          </h2>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            {getDifficultyLabel(summary.difficulty)} · Free-Flow · Seed #
            {summary.promptSeed}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
              settlement?.status === "unranked"
                ? "border-[var(--error)]/40 bg-[var(--error)]/10 text-[var(--error)]"
                : summary.metrics.isLeaderboardEligible
                  ? "border-[var(--accent)]/40 bg-[var(--accent)]/10 text-[var(--accent)]"
                  : "border-[var(--error)]/40 bg-[var(--error)]/10 text-[var(--error)]"
            }`}
          >
            {settlement?.status === "unranked"
              ? "Unranked (local only)"
              : formatEligibilityLabel(summary.metrics)}
          </span>

          {/* First focusable element so Tab + Enter from the focused summary triggers Next Sprint. */}
          <button
            type="button"
            onClick={onRestart}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)]"
          >
            Next Sprint
          </button>
        </div>
      </div>

      <div
        className={
          isSidebar
            ? "grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]"
            : "flex flex-col gap-6"
        }
      >
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/50 p-3.5">
              <div className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
                Net WPM
              </div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--accent)]">
                {(summary.metrics.wpmTenths / 10).toFixed(1)}
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/50 p-3.5">
              <div className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
                Accuracy
              </div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--text)]">
                {(summary.metrics.accuracyBps / 100).toFixed(1)}%
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/50 p-3.5">
              <div className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
                Gross WPM
              </div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--text)]">
                {(summary.metrics.grossWpmTenths / 10).toFixed(1)}
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/50 p-3.5">
              <div className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
                Time
              </div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--text)]">
                {(summary.elapsedMs / 1000).toFixed(1)}s
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[var(--muted)]">
            <span>
              Corrected errors:{" "}
              <strong className="font-medium tabular-nums text-[var(--text)]">
                {summary.correctedErrors}
              </strong>
            </span>
            <span>
              Uncorrected errors:{" "}
              <strong className="font-medium tabular-nums text-[var(--text)]">
                {summary.uncorrectedErrors}
              </strong>
            </span>
            {summary.telemetry.meanIkiMs > 0 ? (
              <span>
                Mean IKI:{" "}
                <strong className="font-medium tabular-nums text-[var(--text)]">
                  {Math.round(summary.telemetry.meanIkiMs)}ms
                </strong>
              </span>
            ) : null}
            {summary.telemetry.pasteBlockedCount > 0 ? (
              <span className="text-[var(--error)]">
                Paste blocked:{" "}
                <strong className="font-medium tabular-nums">
                  {summary.telemetry.pasteBlockedCount}
                </strong>
              </span>
            ) : null}
          </div>

          {topHardestWords.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-[var(--muted)]">
                Slowest / missed words:
              </span>
              {topHardestWords.map((item) => (
                <span
                  key={`${item.wordIndex}-${item.word}`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-1 font-mono text-[var(--text)]"
                >
                  <span>{item.word}</span>
                  <span className="text-[11px] tabular-nums text-[var(--muted)]">
                    {(item.durationMs / 1000).toFixed(2)}s
                  </span>
                  {item.errors > 0 ? (
                    <span className="text-[11px] font-medium tabular-nums text-[var(--error)]">
                      {item.errors} err
                    </span>
                  ) : null}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        {showSparkline ? (
          <div className="flex flex-col justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/35 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--text)]">
                WPM Over Time
              </span>
              <span className="text-[11px] text-[var(--muted)]">
                1s intervals
              </span>
            </div>
            <WpmSparkline buckets={summary.buckets} />
          </div>
        ) : null}
      </div>

      {settlement ? (
        <div
          role="status"
          data-testid="settlement-status"
          data-settlement-status={settlement.status}
          className={
            settlement.status === "error" || settlement.status === "unranked"
              ? "rounded-lg border border-[var(--error)]/30 bg-[var(--error)]/5 px-4 py-2.5 text-xs font-medium text-[var(--error)]"
              : settlement.status === "saved" && settlement.isNewPersonalBest
                ? "rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-4 py-2.5 text-xs font-semibold text-[var(--accent)]"
                : "rounded-lg border border-[var(--accent)]/25 bg-[var(--accent)]/5 px-4 py-2.5 text-xs font-medium text-[var(--text)]"
          }
        >
          {settlement.status === "saving"
            ? "Saving sprint to your profile…"
            : settlement.status === "error"
              ? "Could not save sprint to your profile."
              : settlement.status === "unranked"
                ? "Unranked — local only (ranked session unavailable)."
                : settlement.isNewPersonalBest
                  ? "New Personal Best!"
                  : settlement.isRanked === false || settlement.flagged
                    ? "Unranked — saved to history"
                    : "Saved to Profile"}
        </div>
      ) : (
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
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
        <div
          role="group"
          aria-label="Quick difficulty switch"
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/50 p-1"
        >
          {DIFFICULTY_OPTIONS.map((tier) => {
            const isSelected = summary.difficulty === tier.id;
            return (
              <button
                key={tier.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onChangeDifficulty(tier.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  isSelected
                    ? "bg-[var(--surface)] text-[var(--accent)]"
                    : "text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                {tier.label}
              </button>
            );
          })}
        </div>

        <span className="text-xs text-[var(--muted)]">
          Press{" "}
          <kbd className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
            Tab
          </kbd>{" "}
          +{" "}
          <kbd className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
            Enter
          </kbd>{" "}
          for next sprint
        </span>
      </div>
    </section>
  );
}
