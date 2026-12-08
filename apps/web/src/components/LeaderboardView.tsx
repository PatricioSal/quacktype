"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  LeaderboardResponseSchema,
  type Difficulty,
  type LeaderboardEntryDto,
  type LeaderboardResponse,
  type MatchMode,
} from "@typing-game/shared";
import { useAuthSession } from "@/lib/auth-client";
import { startSocialSignIn, type SocialSignInProvider } from "@/lib/sign-in";

const DIFFICULTY_OPTIONS: readonly { id: Difficulty; label: string }[] = [
  { id: "easy", label: "Easy" },
  { id: "medium", label: "Medium" },
  { id: "hard", label: "Hard" },
];

const MODE_OPTIONS: readonly { id: MatchMode; label: string }[] = [
  { id: "single", label: "Solo" },
  { id: "multiplayer", label: "Multiplayer" },
];

const DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

function formatWpm(wpmTenths: number): string {
  return (wpmTenths / 10).toFixed(1);
}

function formatAccuracy(accuracyBps: number): string {
  return `${(accuracyBps / 100).toFixed(1)}%`;
}

function formatAchievedDate(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return "—";
  }
  return DATE_FORMATTER.format(parsed);
}

function getDifficultyLabel(difficulty: Difficulty): string {
  return (
    DIFFICULTY_OPTIONS.find((item) => item.id === difficulty)?.label ??
    difficulty
  );
}

function getModeLabel(mode: MatchMode): string {
  return MODE_OPTIONS.find((item) => item.id === mode)?.label ?? mode;
}

function RankBadge({ rank }: { rank: number }) {
  if (rank === 1) {
    return (
      <span
        aria-label="1st place"
        className="inline-flex min-w-8 items-center justify-center rounded-full border border-[var(--accent)]/50 bg-[var(--accent)]/15 px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--accent)]"
      >
        #1
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span
        aria-label="2nd place"
        className="inline-flex min-w-8 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--text)]"
      >
        #2
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span
        aria-label="3rd place"
        className="inline-flex min-w-8 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface-alt)]/70 px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--muted)]"
      >
        #3
      </span>
    );
  }
  return (
    <span className="inline-flex min-w-8 items-center justify-center text-xs font-medium tabular-nums text-[var(--muted)]">
      #{rank}
    </span>
  );
}

/**
 * Filterable, keyboard-accessible Global Leaderboard displaying top ranked
 * Personal Bests by difficulty and mode, personal rank highlight, and guest CTA.
 */
export function LeaderboardView() {
  const { user, isPending: isSessionPending } = useAuthSession();
  const currentUserId = user?.id ?? null;

  const [difficulty, setDifficulty] = useState<Difficulty>("easy");
  const [mode, setMode] = useState<MatchMode>("single");
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState<number>(0);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setError(null);

    void (async () => {
      try {
        const response = await fetch(
          `/api/leaderboard?difficulty=${difficulty}&mode=${mode}`,
          { signal: controller.signal },
        );

        if (controller.signal.aborted) {
          return;
        }

        if (!response.ok) {
          setError("Unable to load leaderboard right now.");
          setIsLoading(false);
          return;
        }

        const json: unknown = await response.json();
        if (controller.signal.aborted) {
          return;
        }

        const parsed = LeaderboardResponseSchema.safeParse(json);
        if (!parsed.success) {
          setError("Unable to load leaderboard right now.");
          setIsLoading(false);
          return;
        }

        setData(parsed.data);
        setIsLoading(false);
      } catch (err: unknown) {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        setError("Unable to load leaderboard right now.");
        setIsLoading(false);
      }
    })();

    return () => {
      controller.abort();
    };
  }, [difficulty, mode, currentUserId, reloadToken]);

  async function handleSocialSignIn(provider: SocialSignInProvider) {
    setSignInError(null);
    const errorMessage = await startSocialSignIn(provider);
    if (errorMessage) {
      setSignInError(errorMessage);
    }
  }

  const activeDifficultyLabel = getDifficultyLabel(difficulty);
  const activeModeLabel = getModeLabel(mode);
  const entries: LeaderboardEntryDto[] = data?.entries ?? [];
  const showGuestCta = !isSessionPending && !user;

  return (
    <section
      aria-label="Global leaderboard rankings"
      className="flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div
          role="group"
          aria-label="Difficulty filter"
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/60 p-1"
        >
          {DIFFICULTY_OPTIONS.map((tier) => {
            const isSelected = difficulty === tier.id;
            return (
              <button
                key={tier.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setDifficulty(tier.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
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

        <div
          role="tablist"
          aria-label="Mode filter"
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/60 p-1"
        >
          {MODE_OPTIONS.map((item) => {
            const isSelected = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setMode(item.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  isSelected
                    ? "bg-[var(--surface)] text-[var(--accent)]"
                    : "text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {!isLoading &&
      !error &&
      data &&
      data.difficulty === difficulty &&
      data.mode === mode &&
      data.currentUserRank !== null ? (
        <div
          role="status"
          data-testid="current-user-rank-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-4 py-3 text-sm text-[var(--text)]"
        >
          <span className="font-medium">
            Your Rank:{" "}
            <strong className="font-semibold tabular-nums text-[var(--accent)]">
              #{data.currentUserRank}
            </strong>{" "}
            of{" "}
            <span className="tabular-nums">{data.totalPlayers}</span>
            {data.currentUserEntry ? (
              <>
                {" — "}
                <span className="font-semibold tabular-nums">
                  {formatWpm(data.currentUserEntry.bestWpmTenths)} WPM
                </span>
                {" · "}
                <span className="tabular-nums">
                  {formatAccuracy(data.currentUserEntry.accuracyBps)}
                </span>
              </>
            ) : null}
          </span>
          <span className="text-xs text-[var(--muted)]">
            {activeDifficultyLabel} · {activeModeLabel}
          </span>
        </div>
      ) : null}

      {showGuestCta ? (
        <div
          role="note"
          className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-alt)]/50 px-4 py-3 text-xs text-[var(--muted)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>
              Sign in with GitHub or Google to post your Personal Best to the
              Global Leaderboard
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleSocialSignIn("github")}
                className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                GitHub
              </button>
              <button
                type="button"
                onClick={() => void handleSocialSignIn("google")}
                className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Google
              </button>
            </div>
          </div>
          {signInError ? (
            <p
              role="alert"
              className="rounded border border-[var(--error)]/40 bg-[var(--error)]/10 px-2.5 py-1.5 text-xs text-[var(--error)]"
            >
              {signInError}
            </p>
          ) : null}
          <p className="text-[11px] text-[var(--muted)]">
            13+ (16+ in the EEA/UK) ·{" "}
            <Link
              href="/terms"
              className="text-[var(--accent)] underline-offset-2 hover:underline"
            >
              Terms
            </Link>{" "}
            /{" "}
            <Link
              href="/privacy"
              className="text-[var(--accent)] underline-offset-2 hover:underline"
            >
              Privacy Policy
            </Link>
          </p>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--error)]/40 bg-[var(--error)]/10 px-4 py-3 text-sm text-[var(--error)]"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setReloadToken((prev) => prev + 1)}
            className="rounded-md border border-[var(--error)]/40 bg-[var(--surface)] px-3 py-1 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            Retry
          </button>
        </div>
      ) : null}

      {isLoading ? (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center text-sm text-[var(--muted)]"
        >
          Loading {activeDifficultyLabel} · {activeModeLabel} leaderboard…
        </div>
      ) : !error && entries.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
          <p className="max-w-md text-sm leading-relaxed text-[var(--muted)]">
            No ranked scores yet for {activeDifficultyLabel} · {activeModeLabel}
            . Complete a sprint with ≥ 85% accuracy while signed in to claim #1!
          </p>
          <Link
            href="/"
            className="inline-flex items-center rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            Go to Solo Arena
          </Link>
        </div>
      ) : !error ? (
        <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-alt)]/50 text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
                <th scope="col" className="px-4 py-3">
                  Rank
                </th>
                <th scope="col" className="px-4 py-3">
                  Player
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Net WPM
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Accuracy
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Achieved
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {entries.map((entry) => {
                const isCurrentUser =
                  currentUserId !== null && entry.userId === currentUserId;
                return (
                  <tr
                    key={`${entry.userId}-${entry.rank}`}
                    className={
                      isCurrentUser
                        ? "bg-[var(--accent)]/10"
                        : "transition-colors hover:bg-[var(--surface-alt)]/40"
                    }
                  >
                    <td className="whitespace-nowrap px-4 py-3">
                      <RankBadge rank={entry.rank} />
                    </td>
                    <td className="px-4 py-3 font-medium text-[var(--text)]">
                      <span className="inline-flex items-center gap-2">
                        <span className="truncate">{entry.displayName}</span>
                        {isCurrentUser ? (
                          <span className="rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/15 px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                            You
                          </span>
                        ) : null}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-[var(--accent)]">
                      {formatWpm(entry.bestWpmTenths)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-[var(--text)]">
                      {formatAccuracy(entry.accuracyBps)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right text-xs tabular-nums text-[var(--muted)]">
                      {formatAchievedDate(entry.achievedAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
