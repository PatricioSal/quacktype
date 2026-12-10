"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import {
  ProfileResponseSchema,
  resolveDuckCosmetics,
  type PersonalBestDto,
  type ProfileResponse,
  type RecentMatchDto,
} from "@typing-game/shared";
import { signOut, useAuthSession } from "@/lib/auth-client";
import {
  DIFFICULTY_OPTIONS,
  formatAccuracy,
  formatDate,
  formatDurationSeconds,
  formatWpm,
  getDifficultyLabel,
  getModeLabel,
} from "@/lib/format";
import { startSocialSignIn, type SocialSignInProvider } from "@/lib/sign-in";
import { EmailAuthForm } from "@/components/EmailAuthForm";
import { DuckAvatar } from "@/components/DuckAvatar";
import { PlayerBadge } from "@/components/PlayerBadge";
import { useOptionalPreferences } from "@/components/PreferencesProvider";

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
  const [signInError, setSignInError] = useState<string | null>(null);

  async function handleSocialSignIn(provider: SocialSignInProvider) {
    setSignInError(null);
    const errorMessage = await startSocialSignIn(provider);
    if (errorMessage) {
      setSignInError(errorMessage);
    }
  }

  return (
    <section
      aria-label="Sign in to view profile"
      className="mx-auto flex w-full max-w-2xl flex-col gap-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8"
    >
      <div className="space-y-2">
        <h2 className="text-xl font-semibold tracking-tight text-[var(--text)]">
          Sign in to join the Global Leaderboard
        </h2>
        <p className="text-sm leading-relaxed text-[var(--muted)]">
          Save your fastest sprints, climb the global rankings, and keep your
          Personal Bests waiting every time you come back.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="button"
          onClick={() => void handleSocialSignIn("github")}
          className="inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          Continue with GitHub
        </button>
        <button
          type="button"
          onClick={() => void handleSocialSignIn("google")}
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

      {signInError ? (
        <p
          role="alert"
          className="rounded border border-[var(--error)]/40 bg-[var(--error)]/10 px-3 py-2 text-xs text-[var(--error)]"
        >
          {signInError}
        </p>
      ) : null}

      <p className="text-xs leading-relaxed text-[var(--muted)]">
        By signing in, you confirm you are 13+ (16+ in the EEA/UK) and agree to
        our{" "}
        <Link
          href="/terms"
          className="text-[var(--accent)] underline-offset-2 hover:underline"
        >
          Terms
        </Link>{" "}
        and{" "}
        <Link
          href="/privacy"
          className="text-[var(--accent)] underline-offset-2 hover:underline"
        >
          Privacy Policy
        </Link>
        .
      </p>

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
  const prefs = useOptionalPreferences();
  const currentUserId = user?.id ?? null;

  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState<number>(0);

  const [isDeleteOpen, setIsDeleteOpen] = useState<boolean>(false);
  const [confirmInput, setConfirmInput] = useState<string>("");
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [accountDeleted, setAccountDeleted] = useState<boolean>(false);
  const [profilePublicState, setProfilePublicState] = useState<boolean>(true);
  const [isSavingVisibility, setIsSavingVisibility] = useState<boolean>(false);
  const [visibilityError, setVisibilityError] = useState<string | null>(null);
  const deleteConfirmId = useId();
  const visibilityLabelId = useId();
  const visibilityDescId = useId();

  useEffect(() => {
    if (isSessionPending || !currentUserId) {
      setProfile(null);
      setIsLoading(false);
      setError(null);
      setIsDeleteOpen(false);
      setConfirmInput("");
      setDeleteError(null);
      return;
    }

    setAccountDeleted(false);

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
        setProfilePublicState(
          parsed.data.user.profilePublic ?? prefs?.profilePublic ?? true,
        );
        setVisibilityError(null);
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

  const resolvedProfilePublic = profile?.user.profilePublic ?? profilePublicState;

  async function handleToggleProfileVisibility() {
    if (isSavingVisibility || !profile) {
      return;
    }

    const next = !resolvedProfilePublic;
    setIsSavingVisibility(true);
    setVisibilityError(null);

    try {
      if (prefs?.updateProfilePublic) {
        const result = await prefs.updateProfilePublic(next);
        if (!result.ok) {
          setVisibilityError(
            result.error ?? "Unable to update profile visibility right now.",
          );
          return;
        }
      } else {
        const response = await fetch("/api/preferences", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ profilePublic: next }),
        });

        if (!response.ok) {
          setVisibilityError("Unable to update profile visibility right now.");
          return;
        }
      }

      setProfilePublicState(next);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              user: {
                ...prev.user,
                profilePublic: next,
              },
            }
          : prev,
      );
    } catch {
      setVisibilityError(
        "Network error while updating profile visibility. Please try again.",
      );
    } finally {
      setIsSavingVisibility(false);
    }
  }

  async function handleConfirmDeleteAccount() {
    if (confirmInput.trim() !== "DELETE" || isDeleting) {
      return;
    }

    setIsDeleting(true);
    setDeleteError(null);

    try {
      const response = await fetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: "DELETE" }),
      });

      if (!response.ok) {
        let message = "Unable to delete account right now. Please try again.";
        try {
          const payload = (await response.json()) as { error?: unknown };
          if (typeof payload.error === "string" && payload.error.trim()) {
            message = `Unable to delete account (${payload.error}).`;
          }
        } catch {
          // Ignore non-JSON error responses.
        }
        setDeleteError(message);
        return;
      }

      await Promise.resolve(signOut()).catch(() => {
        // Avoid unhandled rejections if session was already cleared by cascade.
      });
      setProfile(null);
      setIsDeleteOpen(false);
      setConfirmInput("");
      setDeleteError(null);
      setAccountDeleted(true);
    } catch {
      setDeleteError(
        "Network error while deleting your account. Please try again.",
      );
    } finally {
      setIsDeleting(false);
    }
  }

  if (accountDeleted) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-col items-center justify-center gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center"
      >
        <p className="text-sm font-medium text-[var(--text)]">
          Your account has been permanently deleted.
        </p>
        <Link
          href="/"
          className="inline-flex items-center rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          Return to Solo Arena
        </Link>
      </div>
    );
  }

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
  const activeDuck = resolveDuckCosmetics(prefs?.visual.duck);

  return (
    <div className="flex flex-col gap-6">
      {/* 1. Profile Header with Framed Duck Portrait */}
      <section
        aria-label="Account details"
        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6"
      >
        <div className="flex min-w-0 items-center gap-4">
          <DuckAvatar duck={activeDuck} size={68} framed />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="truncate text-xl font-bold tracking-tight text-[var(--text)]">
                {profile.user.displayName}
              </h2>
              {profile.user.role === "admin" ? (
                <span className="inline-flex items-center rounded-full border border-[var(--accent)]/50 bg-[var(--accent)]/15 px-2.5 py-0.5 text-xs font-semibold text-[var(--accent)]">
                  Admin
                </span>
              ) : null}
              <PlayerBadge badge={profile.user.badge} variant="pill" />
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
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/support"
            className="inline-flex items-center rounded-lg border border-amber-400/45 bg-amber-400/10 px-3.5 py-2 text-xs font-semibold text-amber-300 transition-colors hover:bg-amber-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            {profile.user.plan === "pro" ? "Supporter · Tip" : "Support QuackType"}
          </Link>
          <Link
            href="/friends"
            className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            Friends
          </Link>
          <Link
            href="/settings"
            className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            Settings
          </Link>
        </div>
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

      {/* 3. Personal Bests (3 full-width difficulty cards) */}
      <section aria-label="Personal bests" className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--muted)]">
          Personal Bests
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {DIFFICULTY_OPTIONS.map((tier) => {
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

                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/45 px-3 py-2 text-xs">
                    <span className="shrink-0 font-medium text-[var(--muted)]">
                      Solo
                    </span>
                    {soloPb ? (
                      <span className="whitespace-nowrap text-right font-semibold tabular-nums text-[var(--text)]">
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

                  <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/45 px-3 py-2 text-xs">
                    <span className="shrink-0 font-medium text-[var(--muted)]">
                      Multiplayer
                    </span>
                    {mpPb ? (
                      <span className="whitespace-nowrap text-right font-semibold tabular-nums text-[var(--text)]">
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

      {/* 5. Account & Privacy */}
      <section
        aria-label="Account and privacy"
        className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/45 px-4 py-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                id={visibilityLabelId}
                className="text-sm font-medium text-[var(--text)]"
              >
                Public profile &amp; match history
              </span>
              {resolvedProfilePublic ? (
                <Link
                  href={`/players/${encodeURIComponent(profile.user.id)}`}
                  className="text-xs font-medium text-[var(--accent)] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  View public profile
                </Link>
              ) : null}
            </div>
            <p
              id={visibilityDescId}
              className="text-xs leading-relaxed text-[var(--muted)]"
            >
              When enabled, players can view your display name, duck, lifetime
              stats, personal bests, and recent solo or public matches. Email,
              plan, role, private rooms, and flagged runs are never shown.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={resolvedProfilePublic}
            aria-labelledby={visibilityLabelId}
            aria-describedby={visibilityDescId}
            disabled={isSavingVisibility}
            onClick={() => void handleToggleProfileVisibility()}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              resolvedProfilePublic
                ? "border-[var(--accent)] bg-[var(--accent)]"
                : "border-[var(--border)] bg-[var(--bg)]"
            }`}
          >
            <span
              aria-hidden="true"
              className={`inline-block h-4 w-4 rounded-full transition-transform ${
                resolvedProfilePublic
                  ? "translate-x-5 bg-[var(--bg)]"
                  : "translate-x-1 bg-[var(--muted)]"
              }`}
            />
          </button>
        </div>

        {visibilityError ? (
          <p
            role="alert"
            className="rounded border border-[var(--error)]/40 bg-[var(--error)]/10 px-3 py-2 text-xs text-[var(--error)]"
          >
            {visibilityError}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--muted)]">
              Account &amp; Privacy
            </h2>
            <p className="text-xs leading-relaxed text-[var(--muted)]">
              Review our{" "}
              <Link
                href="/privacy"
                className="text-[var(--accent)] underline-offset-2 hover:underline"
              >
                Privacy Policy
              </Link>{" "}
              or permanently delete your QuackType account and all associated
              data.
            </p>
          </div>

          {!isDeleteOpen ? (
            <button
              type="button"
              onClick={() => {
                setDeleteError(null);
                setConfirmInput("");
                setIsDeleteOpen(true);
              }}
              className="inline-flex items-center rounded-lg border border-[var(--error)]/40 bg-[var(--error)]/10 px-3.5 py-2 text-xs font-semibold text-[var(--error)] transition-colors hover:bg-[var(--error)]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--error)]"
            >
              Delete account
            </button>
          ) : null}
        </div>

        {isDeleteOpen ? (
          <div className="space-y-4 rounded-lg border border-[var(--error)]/40 bg-[var(--error)]/5 p-4">
            <p className="text-xs leading-relaxed text-[var(--text)]">
              This action is permanent and cannot be undone. Your account
              credentials, OAuth links, preferences, personal bests, leaderboard
              rank, and match history will be permanently deleted.
            </p>

            <div className="max-w-xs space-y-1.5">
              <label
                htmlFor={deleteConfirmId}
                className="block text-xs font-medium text-[var(--muted)]"
              >
                Type DELETE to confirm
              </label>
              <input
                id={deleteConfirmId}
                type="text"
                autoComplete="off"
                placeholder="DELETE"
                value={confirmInput}
                disabled={isDeleting}
                onChange={(event) => setConfirmInput(event.target.value)}
                className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--error)]"
              />
            </div>

            {deleteError ? (
              <p
                role="alert"
                className="rounded border border-[var(--error)]/40 bg-[var(--error)]/10 px-3 py-2 text-xs text-[var(--error)]"
              >
                {deleteError}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={confirmInput.trim() !== "DELETE" || isDeleting}
                onClick={() => void handleConfirmDeleteAccount()}
                className="inline-flex items-center rounded-lg bg-[var(--error)] px-3.5 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--error)]"
              >
                {isDeleting ? "Deleting account…" : "Permanently delete account"}
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => {
                  setIsDeleteOpen(false);
                  setConfirmInput("");
                  setDeleteError(null);
                }}
                className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
