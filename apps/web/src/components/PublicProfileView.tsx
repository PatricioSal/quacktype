"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  FriendRelationshipResponseSchema,
  PublicPlayerProfileResponseSchema,
  resolveDuckCosmetics,
  type FriendRelationshipStatus,
  type PersonalBestDto,
  type PublicPlayerProfileResponse,
  type PublicRecentMatchDto,
} from "@typing-game/shared";
import { useAuthSession } from "@/lib/auth-client";
import {
  DIFFICULTY_OPTIONS,
  formatAccuracy,
  formatDate,
  formatDurationSeconds,
  formatMemberSince,
  formatWpm,
  getDifficultyLabel,
  getModeLabel,
} from "@/lib/format";
import { DuckAvatar } from "@/components/DuckAvatar";

export interface PublicProfileViewProps {
  userId: string;
}

function PublicMatchStatusBadge({ match }: { match: PublicRecentMatchDto }) {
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

/**
 * Privacy-hardened public player profile displaying non-PII stats, Personal Bests,
 * and recent solo/public match history.
 */
export function PublicProfileView({ userId }: PublicProfileViewProps) {
  const { user } = useAuthSession();
  const isOwner = Boolean(user && user.id === userId);

  const [profile, setProfile] = useState<PublicPlayerProfileResponse | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [statusError, setStatusError] = useState<
    "not_found" | "rate_limited" | "error" | null
  >(null);
  const [reloadToken, setReloadToken] = useState<number>(0);
  const [copied, setCopied] = useState<boolean>(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [friendStatus, setFriendStatus] =
    useState<FriendRelationshipStatus | null>(null);
  const [isUpdatingFriend, setIsUpdatingFriend] = useState<boolean>(false);
  const [friendError, setFriendError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setStatusError(null);
    setProfile(null);

    void (async () => {
      try {
        const response = await fetch(
          `/api/players/${encodeURIComponent(userId)}`,
          { signal: controller.signal },
        );

        if (controller.signal.aborted) {
          return;
        }

        if (response.status === 404 || response.status === 400) {
          setStatusError("not_found");
          setIsLoading(false);
          return;
        }

        if (response.status === 429) {
          setStatusError("rate_limited");
          setIsLoading(false);
          return;
        }

        if (!response.ok) {
          setStatusError("error");
          setIsLoading(false);
          return;
        }

        const json: unknown = await response.json();
        if (controller.signal.aborted) {
          return;
        }

        const parsed = PublicPlayerProfileResponseSchema.safeParse(json);
        if (!parsed.success) {
          setStatusError("error");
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
        setStatusError("error");
        setIsLoading(false);
      }
    })();

    return () => {
      controller.abort();
    };
  }, [userId, reloadToken]);

  const currentUserId = user?.id ?? null;
  const loadedPlayerId = profile?.player.id ?? null;

  useEffect(() => {
    if (!currentUserId || !loadedPlayerId || currentUserId === loadedPlayerId) {
      setFriendStatus(null);
      setFriendError(null);
      return;
    }

    const controller = new AbortController();
    setFriendError(null);

    void (async () => {
      try {
        const response = await fetch(
          `/api/friends/${encodeURIComponent(loadedPlayerId)}`,
          { signal: controller.signal },
        );
        if (!response.ok || controller.signal.aborted) {
          return;
        }
        const json: unknown = await response.json();
        if (controller.signal.aborted) {
          return;
        }
        const parsed = FriendRelationshipResponseSchema.safeParse(json);
        if (parsed.success) {
          setFriendStatus(parsed.data.status);
        }
      } catch {
        // Non-critical relationship check falls back cleanly.
      }
    })();

    return () => {
      controller.abort();
    };
  }, [currentUserId, loadedPlayerId]);

  async function handleAddFriend() {
    if (!profile || isUpdatingFriend) {
      return;
    }
    setIsUpdatingFriend(true);
    setFriendError(null);
    try {
      const response = await fetch("/api/friends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId: profile.player.id }),
      });
      if (!response.ok) {
        let message = "Unable to send friend request right now.";
        try {
          const payload = (await response.json()) as { error?: unknown };
          if (payload.error === "FRIENDS_LIMIT_REACHED") {
            message = "Friends limit reached.";
          } else if (payload.error === "PENDING_LIMIT_REACHED") {
            message = "Too many pending outgoing requests.";
          }
        } catch {
          // Keep default error message.
        }
        setFriendError(message);
        return;
      }
      const json: unknown = await response.json().catch(() => null);
      const parsed = FriendRelationshipResponseSchema.safeParse(json);
      setFriendStatus(parsed.success ? parsed.data.status : "pending_sent");
    } catch {
      setFriendError("Network error while sending friend request.");
    } finally {
      setIsUpdatingFriend(false);
    }
  }

  async function handleAcceptFriend() {
    if (!profile || isUpdatingFriend) {
      return;
    }
    setIsUpdatingFriend(true);
    setFriendError(null);
    try {
      const response = await fetch(
        `/api/friends/${encodeURIComponent(profile.player.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "accept" }),
        },
      );
      if (!response.ok) {
        setFriendError("Unable to accept friend request right now.");
        return;
      }
      const json: unknown = await response.json().catch(() => null);
      const parsed = FriendRelationshipResponseSchema.safeParse(json);
      setFriendStatus(parsed.success ? parsed.data.status : "accepted");
    } catch {
      setFriendError("Network error while accepting friend request.");
    } finally {
      setIsUpdatingFriend(false);
    }
  }

  async function handleRemoveOrCancelFriend() {
    if (!profile || isUpdatingFriend) {
      return;
    }
    setIsUpdatingFriend(true);
    setFriendError(null);
    try {
      const response = await fetch(
        `/api/friends/${encodeURIComponent(profile.player.id)}`,
        {
          method: "DELETE",
        },
      );
      if (!response.ok) {
        setFriendError("Unable to update friend status right now.");
        return;
      }
      setFriendStatus("none");
    } catch {
      setFriendError("Network error while updating friend status.");
    } finally {
      setIsUpdatingFriend(false);
    }
  }

  async function handleCopyProfileLink() {
    if (!profile) {
      return;
    }
    const profilePath = `/players/${encodeURIComponent(profile.player.id)}`;
    const origin =
      typeof window !== "undefined" &&
      window.location?.origin &&
      window.location.origin !== "null"
        ? window.location.origin
        : "";
    const profileUrl = origin ? `${origin}${profilePath}` : profilePath;

    try {
      await navigator.clipboard?.writeText(profileUrl);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch {
      // Clipboard write may be unavailable in restricted contexts.
    }
  }

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center text-sm text-[var(--muted)]"
      >
        Loading player profile…
      </div>
    );
  }

  if (statusError === "not_found") {
    return (
      <section
        aria-label="Profile unavailable"
        className="mx-auto flex w-full max-w-xl flex-col items-center gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center"
      >
        <h2 className="text-lg font-semibold text-[var(--text)]">
          Profile unavailable
        </h2>
        <p className="text-sm leading-relaxed text-[var(--muted)]">
          {isOwner
            ? "Your profile is currently private. Manage visibility in your Profile."
            : "This player does not exist or has chosen to keep their profile private."}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          {isOwner ? (
            <Link
              href="/profile"
              className="inline-flex items-center rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Manage in Profile
            </Link>
          ) : null}
          <Link
            href="/leaderboard"
            className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            Back to Leaderboard
          </Link>
        </div>
      </section>
    );
  }

  if (statusError === "rate_limited") {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--error)]/40 bg-[var(--error)]/10 px-4 py-3 text-sm text-[var(--error)]"
      >
        <span>Too many requests. Please wait a moment and try again.</span>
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

  if (statusError === "error" || !profile) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--error)]/40 bg-[var(--error)]/10 px-4 py-3 text-sm text-[var(--error)]"
      >
        <span>Unable to load this player profile right now.</span>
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

  const pbByKey = new Map<string, PersonalBestDto>();
  for (const pb of profile.personalBests) {
    pbByKey.set(`${pb.difficulty}:${pb.mode}`, pb);
  }
  const duck = resolveDuckCosmetics(profile.player.duck);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/leaderboard"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted)] transition-colors hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <span aria-hidden="true">←</span>
          <span>Back to Leaderboard</span>
        </Link>
      </div>

      {/* 1. Public Player Header */}
      <section
        aria-label="Player summary"
        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6"
      >
        <div className="flex min-w-0 items-center gap-4">
          <DuckAvatar duck={duck} size={68} framed />
          <div className="min-w-0 space-y-1">
            <h1 className="truncate text-xl font-bold tracking-tight text-[var(--text)]">
              {profile.player.displayName}
            </h1>
            <p className="text-xs text-[var(--muted)]">
              Member since {formatMemberSince(profile.player.memberSince)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isOwner ? (
            <Link
              href="/profile"
              className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Manage in Profile
            </Link>
          ) : currentUserId && friendStatus !== null ? (
            friendStatus === "none" ? (
              <button
                type="button"
                disabled={isUpdatingFriend}
                onClick={() => void handleAddFriend()}
                className="inline-flex items-center rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {isUpdatingFriend ? "Sending…" : "Add Friend"}
              </button>
            ) : friendStatus === "pending_sent" ? (
              <>
                <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-1 text-xs font-medium text-[var(--muted)]">
                  Request Sent
                </span>
                <button
                  type="button"
                  disabled={isUpdatingFriend}
                  onClick={() => void handleRemoveOrCancelFriend()}
                  className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[var(--error)]/50 hover:text-[var(--error)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  Cancel Request
                </button>
              </>
            ) : friendStatus === "pending_received" ? (
              <>
                <button
                  type="button"
                  disabled={isUpdatingFriend}
                  onClick={() => void handleAcceptFriend()}
                  className="inline-flex items-center rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  Accept Friend
                </button>
                <button
                  type="button"
                  disabled={isUpdatingFriend}
                  onClick={() => void handleRemoveOrCancelFriend()}
                  className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[var(--error)]/50 hover:text-[var(--error)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  Decline
                </button>
              </>
            ) : (
              <>
                <span className="inline-flex items-center rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/15 px-2.5 py-1 text-xs font-semibold text-[var(--accent)]">
                  Friends
                </span>
                <button
                  type="button"
                  disabled={isUpdatingFriend}
                  onClick={() => void handleRemoveOrCancelFriend()}
                  className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[var(--error)]/50 hover:text-[var(--error)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--error)]"
                >
                  Remove Friend
                </button>
              </>
            )
          ) : null}
          <button
            type="button"
            onClick={() => void handleCopyProfileLink()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            {copied ? "Copied!" : "Copy Profile Link"}
          </button>
        </div>
      </section>

      {friendError ? (
        <p
          role="alert"
          className="rounded-lg border border-[var(--error)]/40 bg-[var(--error)]/10 px-3.5 py-2 text-xs text-[var(--error)]"
        >
          {friendError}
        </p>
      ) : null}

      {/* 2. Lifetime Stats Row */}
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

      {/* 3. Personal Bests */}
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

      {/* 4. Recent Public Matches */}
      <section aria-label="Recent public matches" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--muted)]">
            Recent Matches
          </h2>
          <span className="text-xs text-[var(--muted)]">
            Recent solo &amp; public matches (private rooms hidden)
          </span>
        </div>

        {profile.recentMatches.length === 0 ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center text-sm text-[var(--muted)]">
            No recent solo or public matches yet.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
            <table
              aria-label="Recent public matches"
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
                {profile.recentMatches.map((match, index) => (
                  <tr
                    key={`${match.createdAt}-${index}`}
                    className="transition-colors hover:bg-[var(--surface-alt)]/40"
                  >
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-[var(--text)]">
                      {getDifficultyLabel(match.difficulty)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-[var(--muted)]">
                      <span>{getModeLabel(match.mode)}</span>
                      {match.mode === "multiplayer" &&
                      match.placement !== null ? (
                        <span className="ml-1.5 text-xs tabular-nums text-[var(--muted)]">
                          (#{match.placement}/{match.playerCount})
                        </span>
                      ) : null}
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
                      <PublicMatchStatusBadge match={match} />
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
