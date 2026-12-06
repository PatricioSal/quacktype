"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ProfileResponseSchema,
  type Difficulty,
  type MatchMode,
  type PersonalBestDto,
  type ProfileResponse,
  type RecentMatchDto,
} from "@typing-game/shared";
import { signIn, useAuthSession } from "@/lib/auth-client";
import { EmailAuthForm } from "@/components/EmailAuthForm";

const DIFFICULTIES: readonly { id: Difficulty; label: string }[] = [
  { id: "easy", label: "Easy" },
  { id: "medium", label: "Medium" },
  { id: "hard", label: "Hard" },
];

const MODES: readonly { id: MatchMode; label: string }[] = [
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

function formatDurationSeconds(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(1)}s`;
}

function formatDate(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return "—";
  }
  return DATE_FORMATTER.format(parsed);
}

function getDifficultyLabel(difficulty: Difficulty): string {
  return (
    DIFFICULTIES.find((item) => item.id === difficulty)?.label ?? difficulty
  );
}

function getModeLabel(mode: MatchMode): string {
  return MODES.find((item) => item.id === mode)?.label ?? mode;
}

function MatchStatusBadge({ match }: { match: RecentMatchDto }) {
  if (match.flagged) {
    return (
      <span className="inline-flex items-center rounded-full border border-[var(--error)]/40 bg-[var(--error)]/10 px-2 py-0.5 text-[11px] font-medium text-[var(--error)]">
        Flagged
      </span>
    );
  }
  if (match.isRanked) {
    return (
      <span className="inline-flex items-center rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/15 px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
        Ranked
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]">
      Unranked
    </span>
  );
}

function GuestSignInPrompt() {
  function handleSocialSignIn(provider: "github" | "google") {
    void Promise.resolve(signIn.social({ provider })).catch(() => {
      // Better Auth handles redirect/callback errors.
    });
  }

  return (
    <section
      aria-label="Sign in to view profile"
      className="mx-auto flex w-full max-w-2xl flex-col gap-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8"
    >
      <div className="space-y-2">
        <h2 className="text-lg font-semibold tracking-tight text-[var(--text)]">
          Sign in to unlock your Typing Profile
        </h2>
        <p className="text-sm leading-relaxed text-[var(--muted)]">
          Create a free account with GitHub, Google, or email &amp; password to
          save every sprint and track your progress across sessions.
        </p>
      </div>

      <ul className="grid grid-cols-1 gap-2.5 text-sm text-[var(--text)] sm:grid-cols-2">
        <li className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/50 px-3.5 py-2.5">
          Global Leaderboard placement
        </li>
        <li className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/50 px-3.5 py-2.5">
          Personal Bests across Easy/Medium/Hard
        </li>
        <li className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/50 px-3.5 py-2.5">
          Rolling 25-match history
        </li>
        <li className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/50 px-3.5 py-2.5">
          Synced settings across devices
        </li>
      </ul>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="button"
          onClick={() => handleSocialSignIn("github")}
          className="inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          Continue with GitHub
        </button>
        <button
          type="button"
          onClick={() => handleSocialSignIn("google")}
          className="inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          Continue with Google
        </button>
        <Link
          href="/"
          className="ml-auto inline-flex items-center rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          Solo Arena
        </Link>
      </div>

      <div className="border-t border-[var(--border)] pt-5">
        <div className="mx-auto max-w-sm">
          <EmailAuthForm />
        </div>
      </div>
    </section>
  );
}

/**
 * User Profile & Rolling 25-Match History dashboard.
 * Guests see a sign-in prompt and make zero /api/profile fetch calls.
 */
export function ProfileView() {
  const { user, isPending: isSessionPending } = useAuthSession();
  const currentUserId = user?.id ?? null;

  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState<number>(0);

  useEffect(() => {
    if (isSessionPending || !currentUserId) {
      setProfile(null);
      setIsLoading(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    setIsLoading(true);
    setError(null);

    void (async () => {
      try {
        const response = await fetch("/api/profile", {
          signal: controller.signal,
        });

        if (controller.signal.aborted) {
          return;
        }

        if (!response.ok) {
          setError("Unable to load profile right now.");
          setIsLoading(false);
          return;
        }

        const json: unknown = await response.json();
        if (controller.signal.aborted) {
          return;
        }

        const parsed = ProfileResponseSchema.safeParse(json);
        if (!parsed.success) {
          setError("Unable to load profile right now.");
          setIsLoading(false);
          return;
        }

        setProfile(parsed.data);
        setIsLoading(false);
      } catch (err: unknown) {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        setError("Unable to load profile right now.");
        setIsLoading(false);
      }
    })();

    return () => {
      controller.abort();
    };
  }, [isSessionPending, currentUserId, reloadToken]);

  if (isSessionPending) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center text-sm text-[var(--muted)]"
      >
        Checking your session…
      </div>
    );
  }

  if (!user) {
    return <GuestSignInPrompt />;
  }

  if (error) {
    return (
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
    );
  }

  if (isLoading || !profile) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center text-sm text-[var(--muted)]"
      >
        Loading your profile…
      </div>
    );
  }

  const pbByKey = new Map<string, PersonalBestDto>();
  for (const pb of profile.personalBests) {
    pbByKey.set(`${pb.difficulty}:${pb.mode}`, pb);
  }

  return (
    <div className="flex flex-col gap-6">
      {/* 1. Profile Header */}
      <section
        aria-label="Account details"
        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6"
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="truncate text-lg font-semibold tracking-tight text-[var(--text)]">
              {profile.user.displayName}
            </h2>
            <span
              className={
                profile.user.plan === "pro"
                  ? "inline-flex items-center rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/15 px-2.5 py-0.5 text-xs font-semibold text-[var(--accent)]"
                  : "inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-0.5 text-xs font-medium text-[var(--muted)]"
              }
            >
              {profile.user.plan === "pro" ? "Pro" : "Free"}
            </span>
          </div>
          <p className="truncate text-sm text-[var(--muted)]">
            {profile.user.email}
          </p>
        </div>

        <Link
          href="/settings"
          className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          Settings
        </Link>
      </section>

      {/* 2. Lifetime Stats Row (4 cards) */}
      <section
        aria-label="Lifetime stats"
        className="grid grid-cols-2 gap-3.5 sm:grid-cols-4"
      >
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
            Games Played
          </div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--text)]">
            {profile.stats.gamesPlayed.toLocaleString("en-US")}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
            Average WPM
          </div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--accent)]">
            {formatWpm(profile.stats.avgWpmTenths)}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
            Words Typed
          </div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--text)]">
            {profile.stats.totalWordsTyped.toLocaleString("en-US")}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
            Multiplayer Wins
          </div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--text)]">
            {profile.stats.multiplayerWins.toLocaleString("en-US")}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--muted)]">
            Public rooms
          </div>
        </div>
      </section>

      {/* 3. Personal Bests (3 difficulty cards) */}
      <section aria-label="Personal bests" className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--muted)]">
          Personal Bests
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {DIFFICULTIES.map((tier) => {
            const soloPb = pbByKey.get(`${tier.id}:single`);
            const mpPb = pbByKey.get(`${tier.id}:multiplayer`);

            return (
              <div
                key={tier.id}
                data-testid={`pb-card-${tier.id}`}
                className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
              >
                <h3 className="text-base font-semibold text-[var(--text)]">
                  {tier.label}
                </h3>

                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/45 px-3 py-2 text-xs">
                    <span className="font-medium text-[var(--muted)]">Solo</span>
                    {soloPb ? (
                      <span className="font-semibold tabular-nums text-[var(--text)]">
                        <span className="text-[var(--accent)]">
                          {formatWpm(soloPb.bestWpmTenths)} WPM
                        </span>
                        {" · "}
                        <span>{formatAccuracy(soloPb.accuracyBps)}</span>
                      </span>
                    ) : (
                      <span className="text-[var(--muted)]">—</span>
                    )}
                  </div>

                  <div className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/45 px-3 py-2 text-xs">
                    <span className="font-medium text-[var(--muted)]">
                      Multiplayer
                    </span>
                    {mpPb ? (
                      <span className="font-semibold tabular-nums text-[var(--text)]">
                        <span className="text-[var(--accent)]">
                          {formatWpm(mpPb.bestWpmTenths)} WPM
                        </span>
                        {" · "}
                        <span>{formatAccuracy(mpPb.accuracyBps)}</span>
                      </span>
                    ) : (
                      <span className="text-[var(--muted)]">—</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. Recent Matches (rolling up to 25) */}
      <section aria-label="Recent matches" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--muted)]">
            Recent Matches
          </h2>
          <span className="text-xs text-[var(--muted)]">
            Rolling last 25 matches
          </span>
        </div>

        {profile.recentMatches.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
            <p className="max-w-md text-sm leading-relaxed text-[var(--muted)]">
              No completed matches yet — run a sprint to start your history!
            </p>
            <Link
              href="/"
              className="inline-flex items-center rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Go to Solo Arena
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
            <table
              aria-label="Recent matches"
              className="w-full border-collapse text-left text-sm"
            >
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-alt)]/50 text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
                  <th scope="col" className="px-4 py-3">
                    Difficulty
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Mode
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Net WPM
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Accuracy
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Duration
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Date
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {profile.recentMatches.map((match) => (
                  <tr
                    key={match.id}
                    className="transition-colors hover:bg-[var(--surface-alt)]/40"
                  >
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-[var(--text)]">
                      {getDifficultyLabel(match.difficulty)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-[var(--muted)]">
                      {getModeLabel(match.mode)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-[var(--accent)]">
                      {formatWpm(match.wpmTenths)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-[var(--text)]">
                      {formatAccuracy(match.accuracyBps)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-[var(--muted)]">
                      {formatDurationSeconds(match.durationMs)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <MatchStatusBadge match={match} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right text-xs tabular-nums text-[var(--muted)]">
                      {formatDate(match.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
