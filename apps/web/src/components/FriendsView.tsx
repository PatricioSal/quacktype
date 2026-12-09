"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  FriendRelationshipResponseSchema,
  FriendsListResponseSchema,
  resolveDuckCosmetics,
  type FriendsListResponse,
  type PlayerSearchResultDto,
} from "@typing-game/shared";
import { useAuthSession } from "@/lib/auth-client";
import { formatDate, formatWpm } from "@/lib/format";
import { startSocialSignIn, type SocialSignInProvider } from "@/lib/sign-in";
import { DuckAvatar } from "@/components/DuckAvatar";
import { EmailAuthForm } from "@/components/EmailAuthForm";
import { PlayerSearchBar } from "@/components/PlayerSearchBar";

function GuestFriendsPrompt() {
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
      aria-label="Sign in to manage friends"
      className="mx-auto flex w-full max-w-2xl flex-col gap-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8"
    >
      <div className="space-y-2">
        <h2 className="text-xl font-semibold tracking-tight text-[var(--text)]">
          Sign in to add Friends
        </h2>
        <p className="text-sm leading-relaxed text-[var(--muted)]">
          Send friend requests, accept invites, and keep tabs on your typing
          rivals&apos; best sprints.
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
          href="/leaderboard"
          className="ml-auto inline-flex items-center rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          Leaderboard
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

      <div className="border-t border-[var(--border)] pt-5">
        <div className="mx-auto max-w-sm">
          <EmailAuthForm />
        </div>
      </div>
    </section>
  );
}

/**
 * Friends directory, incoming/outgoing request manager, and inline player
 * search with one-click Add Friend actions. Guests see a sign-in prompt and
 * trigger zero /api/friends requests.
 */
export function FriendsView() {
  const { user, isPending: isSessionPending } = useAuthSession();
  const currentUserId = user?.id ?? null;

  const [data, setData] = useState<FriendsListResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState<number>(0);

  useEffect(() => {
    if (isSessionPending || !currentUserId) {
      setData(null);
      setIsLoading(false);
      setLoadError(null);
      setActionError(null);
      setBusyUserId(null);
      return;
    }

    const controller = new AbortController();
    setIsLoading(true);
    setLoadError(null);

    void (async () => {
      try {
        const response = await fetch("/api/friends", {
          signal: controller.signal,
        });

        if (controller.signal.aborted) {
          return;
        }

        if (!response.ok) {
          setLoadError("Unable to load your friends list right now.");
          setIsLoading(false);
          return;
        }

        const json: unknown = await response.json();
        if (controller.signal.aborted) {
          return;
        }

        const parsed = FriendsListResponseSchema.safeParse(json);
        if (!parsed.success) {
          setLoadError("Unable to load your friends list right now.");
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
        setLoadError("Unable to load your friends list right now.");
        setIsLoading(false);
      }
    })();

    return () => {
      controller.abort();
    };
  }, [isSessionPending, currentUserId, reloadToken]);

  async function refreshFriendsList() {
    const response = await fetch("/api/friends");
    if (!response.ok) {
      throw new Error("REFRESH_FAILED");
    }
    const json: unknown = await response.json();
    const parsed = FriendsListResponseSchema.safeParse(json);
    if (!parsed.success) {
      throw new Error("PARSE_FAILED");
    }
    setData(parsed.data);
  }

  async function handleSendRequest(targetUserId: string) {
    if (busyUserId) {
      return;
    }
    setBusyUserId(targetUserId);
    setActionError(null);

    try {
      const response = await fetch("/api/friends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId }),
      });

      if (!response.ok) {
        let message = "Unable to send friend request right now.";
        try {
          const payload = (await response.json()) as { error?: unknown };
          if (payload.error === "FRIENDS_LIMIT_REACHED") {
            message = "Friends limit reached.";
          } else if (payload.error === "PENDING_LIMIT_REACHED") {
            message = "Too many pending outgoing requests.";
          } else if (payload.error === "PLAYER_NOT_FOUND") {
            message = "This player is unavailable for friend requests.";
          }
        } catch {
          // Keep default error message.
        }
        setActionError(message);
        return;
      }

      const json: unknown = await response.json().catch(() => null);
      FriendRelationshipResponseSchema.safeParse(json);
      await refreshFriendsList();
    } catch {
      setActionError("Network error while sending friend request.");
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleAcceptRequest(requesterUserId: string) {
    if (busyUserId) {
      return;
    }
    setBusyUserId(requesterUserId);
    setActionError(null);

    try {
      const response = await fetch(
        `/api/friends/${encodeURIComponent(requesterUserId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "accept" }),
        },
      );

      if (!response.ok) {
        let message = "Unable to accept friend request right now.";
        try {
          const payload = (await response.json()) as { error?: unknown };
          if (payload.error === "FRIENDS_LIMIT_REACHED") {
            message = "Friends limit reached.";
          } else if (payload.error === "REQUEST_NOT_FOUND") {
            message = "This friend request is no longer available.";
          }
        } catch {
          // Keep default error message.
        }
        setActionError(message);
        return;
      }

      await refreshFriendsList();
    } catch {
      setActionError("Network error while accepting friend request.");
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleRemoveOrCancel(otherUserId: string) {
    if (busyUserId) {
      return;
    }
    setBusyUserId(otherUserId);
    setActionError(null);

    try {
      const response = await fetch(
        `/api/friends/${encodeURIComponent(otherUserId)}`,
        {
          method: "DELETE",
        },
      );

      if (!response.ok) {
        setActionError("Unable to update friend status right now.");
        return;
      }

      await refreshFriendsList();
    } catch {
      setActionError("Network error while updating friend status.");
    } finally {
      setBusyUserId(null);
    }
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
    return <GuestFriendsPrompt />;
  }

  if (loadError) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--error)]/40 bg-[var(--error)]/10 px-4 py-3 text-sm text-[var(--error)]"
      >
        <span>{loadError}</span>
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

  if (isLoading || !data) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center text-sm text-[var(--muted)]"
      >
        Loading your friends…
      </div>
    );
  }

  const friendIds = new Set(data.friends.map((f) => f.userId));
  const incomingIds = new Set(data.incoming.map((r) => r.userId));
  const outgoingIds = new Set(data.outgoing.map((r) => r.userId));

  function renderSearchAction(player: PlayerSearchResultDto) {
    if (player.id === currentUserId) {
      return (
        <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--muted)]">
          You
        </span>
      );
    }
    if (friendIds.has(player.id)) {
      return (
        <span className="rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/15 px-2.5 py-1 text-[11px] font-medium text-[var(--accent)]">
          Friends
        </span>
      );
    }
    if (outgoingIds.has(player.id)) {
      return (
        <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--muted)]">
          Request Sent
        </span>
      );
    }
    if (incomingIds.has(player.id)) {
      return (
        <button
          type="button"
          disabled={busyUserId === player.id}
          onClick={() => void handleAcceptRequest(player.id)}
          className="inline-flex items-center rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          {busyUserId === player.id ? "Accepting…" : "Accept"}
        </button>
      );
    }
    return (
      <button
        type="button"
        disabled={busyUserId === player.id}
        onClick={() => void handleSendRequest(player.id)}
        className="inline-flex items-center rounded-lg border border-[var(--accent)]/50 bg-[var(--accent)]/15 px-3 py-1.5 text-xs font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)]/25 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        {busyUserId === player.id ? "Sending…" : "Add Friend"}
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PlayerSearchBar renderAction={renderSearchAction} />

      {actionError ? (
        <p
          role="alert"
          className="rounded-lg border border-[var(--error)]/40 bg-[var(--error)]/10 px-3.5 py-2.5 text-xs text-[var(--error)]"
        >
          {actionError}
        </p>
      ) : null}

      {data.incoming.length > 0 ? (
        <section aria-label="Incoming friend requests" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--muted)]">
              Incoming Requests
            </h2>
            <span className="text-xs tabular-nums text-[var(--muted)]">
              {data.incoming.length}
            </span>
          </div>
          <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
            {data.incoming.map((req) => (
              <li
                key={req.userId}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <DuckAvatar
                    duck={resolveDuckCosmetics(req.duck)}
                    size={36}
                    framed
                  />
                  <div className="min-w-0">
                    {req.profilePublic ? (
                      <Link
                        href={`/players/${encodeURIComponent(req.userId)}`}
                        className="truncate text-sm font-semibold text-[var(--text)] transition-colors hover:text-[var(--accent)] hover:underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      >
                        {req.displayName}
                      </Link>
                    ) : (
                      <span className="truncate text-sm font-semibold text-[var(--text)]">
                        {req.displayName}
                      </span>
                    )}
                    <p className="text-xs text-[var(--muted)]">
                      Requested {formatDate(req.createdAt)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyUserId === req.userId}
                    onClick={() => void handleAcceptRequest(req.userId)}
                    className="inline-flex items-center rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    disabled={busyUserId === req.userId}
                    onClick={() => void handleRemoveOrCancel(req.userId)}
                    className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--error)]/50 hover:text-[var(--error)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    Decline
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-label="Your friends" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--muted)]">
            Your Friends
          </h2>
          <span className="text-xs tabular-nums text-[var(--muted)]">
            {data.friends.length}
          </span>
        </div>

        {data.friends.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center">
            <p className="max-w-md text-sm leading-relaxed text-[var(--muted)]">
              You have no friends yet. Search by display name above or explore
              the Global Leaderboard to add players!
            </p>
            <Link
              href="/leaderboard"
              className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Browse Leaderboard
            </Link>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
            {data.friends.map((friend) => (
              <li
                key={friend.userId}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <DuckAvatar
                    duck={resolveDuckCosmetics(friend.duck)}
                    size={40}
                    framed
                  />
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {friend.profilePublic ? (
                        <Link
                          href={`/players/${encodeURIComponent(friend.userId)}`}
                          className="truncate text-sm font-semibold text-[var(--text)] transition-colors hover:text-[var(--accent)] hover:underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                        >
                          {friend.displayName}
                        </Link>
                      ) : (
                        <>
                          <span className="truncate text-sm font-semibold text-[var(--text)]">
                            {friend.displayName}
                          </span>
                          <span className="rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]">
                            Private profile
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-xs tabular-nums text-[var(--muted)]">
                      {friend.profilePublic ? (
                        <>
                          {friend.bestWpmTenths !== null ? (
                            <>
                              <span className="font-semibold text-[var(--accent)]">
                                Best {formatWpm(friend.bestWpmTenths)} WPM
                              </span>
                              {" · "}
                            </>
                          ) : null}
                          <span>
                            Avg {formatWpm(friend.avgWpmTenths ?? 0)} WPM
                          </span>
                          {" · "}
                          <span>
                            {(friend.gamesPlayed ?? 0).toLocaleString("en-US")}{" "}
                            {friend.gamesPlayed === 1 ? "game" : "games"}
                          </span>
                        </>
                      ) : (
                        <span>Stats hidden while profile is private</span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {friend.profilePublic ? (
                    <Link
                      href={`/players/${encodeURIComponent(friend.userId)}`}
                      className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      View Profile
                    </Link>
                  ) : null}
                  <button
                    type="button"
                    disabled={busyUserId === friend.userId}
                    onClick={() => void handleRemoveOrCancel(friend.userId)}
                    className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1.5 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[var(--error)]/50 hover:text-[var(--error)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--error)]"
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {data.outgoing.length > 0 ? (
        <section aria-label="Sent friend requests" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--muted)]">
              Sent Requests
            </h2>
            <span className="text-xs tabular-nums text-[var(--muted)]">
              {data.outgoing.length}
            </span>
          </div>
          <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
            {data.outgoing.map((req) => (
              <li
                key={req.userId}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <DuckAvatar
                    duck={resolveDuckCosmetics(req.duck)}
                    size={36}
                    framed
                  />
                  <div className="min-w-0">
                    {req.profilePublic ? (
                      <Link
                        href={`/players/${encodeURIComponent(req.userId)}`}
                        className="truncate text-sm font-semibold text-[var(--text)] transition-colors hover:text-[var(--accent)] hover:underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      >
                        {req.displayName}
                      </Link>
                    ) : (
                      <span className="truncate text-sm font-semibold text-[var(--text)]">
                        {req.displayName}
                      </span>
                    )}
                    <p className="text-xs text-[var(--muted)]">
                      Sent {formatDate(req.createdAt)}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busyUserId === req.userId}
                  onClick={() => void handleRemoveOrCancel(req.userId)}
                  className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1.5 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[var(--error)]/50 hover:text-[var(--error)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  Cancel
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
