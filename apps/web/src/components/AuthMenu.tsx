"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { usePreferences } from "@/components/PreferencesProvider";
import { signIn, signOut, useAuthSession } from "@/lib/auth-client";

export function AuthMenu() {
  const { guest } = usePreferences();
  const { user } = useAuthSession();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    }

    function handlePointerDown(event: MouseEvent) {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setMenuOpen(false);
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [menuOpen]);

  function handleSocialSignIn(provider: "github" | "google") {
    void Promise.resolve(signIn.social({ provider })).catch(() => {
      // Errors are surfaced by Better Auth's redirect/callback flow; avoid unhandled rejections.
    });
  }

  function handleSignOut() {
    void Promise.resolve(signOut()).catch(() => {
      // Avoid unhandled rejections if sign-out fails while offline.
    });
  }

  if (user) {
    return (
      <div className="flex shrink-0 items-center gap-2">
        <Link
          href="/profile"
          title="View profile and personal bests"
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <span className="max-w-[10rem] truncate">{user.displayName}</span>
        </Link>

        <button
          type="button"
          onClick={handleSignOut}
          className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          Sign out
        </button>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative flex shrink-0 items-center gap-2">
      <Link
        href="/settings"
        title="Edit guest display name and preferences"
        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        <span className="max-w-[10rem] truncate">{guest.displayName}</span>
      </Link>

      <button
        type="button"
        aria-expanded={menuOpen}
        aria-haspopup="true"
        aria-controls={menuId}
        onClick={() => setMenuOpen((prev) => !prev)}
        className="rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-1 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        Sign in
      </button>

      {menuOpen ? (
        <div
          id={menuId}
          role="group"
          aria-label="Sign in providers"
          className="absolute right-0 top-full z-50 mt-2 w-52 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 shadow-lg"
        >
          <p className="px-2 pb-1.5 text-[11px] font-medium text-[var(--muted)]">
            Sign in to save scores &amp; rank
          </p>
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => handleSocialSignIn("github")}
              className="flex w-full items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Continue with GitHub
            </button>
            <button
              type="button"
              onClick={() => handleSocialSignIn("google")}
              className="flex w-full items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Continue with Google
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
