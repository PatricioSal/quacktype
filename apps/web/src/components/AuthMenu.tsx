"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { resolveDuckCosmetics } from "@typing-game/shared";
import { DuckAvatar } from "@/components/DuckAvatar";
import { usePreferences } from "@/components/PreferencesProvider";
import { EmailAuthForm } from "@/components/EmailAuthForm";
import { signOut, useAuthSession } from "@/lib/auth-client";
import { startSocialSignIn, type SocialSignInProvider } from "@/lib/sign-in";

export function AuthMenu() {
  const pathname = usePathname();
  const { guest, visual } = usePreferences();
  const duck = resolveDuckCosmetics(visual.duck);
  const { user } = useAuthSession();
  const [menuOpen, setMenuOpen] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [pendingProvider, setPendingProvider] = useState<"github" | "google" | null>(null);
  const menuId = useId();
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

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

  async function handleSocialSignIn(provider: SocialSignInProvider) {
    setAuthError(null);
    setPendingProvider(provider);
    try {
      const errorMessage = await startSocialSignIn(provider);
      if (errorMessage) {
        setAuthError(errorMessage);
      }
    } finally {
      setPendingProvider(null);
    }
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
          title="View profile and Duck Locker"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-alt)] py-1 pl-1.5 pr-3 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] sm:min-h-0"
        >
          <span className="relative inline-flex shrink-0 items-center justify-center rounded-full bg-[#0b0d11] p-0.5 ring-1 ring-[#262f3f]">
            <DuckAvatar duck={duck} size={20} />
            <span
              aria-hidden="true"
              className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-[#12161d] bg-[#22c55e]"
            />
          </span>
          <span className="max-w-[10rem] truncate">{guest.displayName}</span>
        </Link>

        <button
          type="button"
          onClick={handleSignOut}
          className="min-h-[44px] rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] sm:min-h-0"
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
        title="Edit guest display name and customize your duck"
        className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-alt)] py-1 pl-1.5 pr-3 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] sm:min-h-0"
      >
        <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-[#0b0d11] p-0.5 ring-1 ring-[#262f3f]">
          <DuckAvatar duck={duck} size={20} />
        </span>
        <span className="max-w-[10rem] truncate">{guest.displayName}</span>
      </Link>

      <button
        type="button"
        aria-expanded={menuOpen}
        aria-haspopup="true"
        aria-controls={menuId}
        onClick={() => setMenuOpen((prev) => !prev)}
        className="min-h-[44px] rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-1 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] sm:min-h-0"
      >
        Sign in
      </button>

      {menuOpen ? (
        <div
          id={menuId}
          role="group"
          aria-label="Sign in providers"
          className="absolute right-0 top-full z-50 mt-2 w-72 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 shadow-lg"
        >
          <p className="pb-2 text-[11px] font-medium text-[var(--muted)]">
            Sign in to save scores &amp; rank
          </p>
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              disabled={pendingProvider !== null}
              onClick={() => void handleSocialSignIn("github")}
              className="flex w-full items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              {pendingProvider === "github" ? "Redirecting…" : "Continue with GitHub"}
            </button>
            <button
              type="button"
              disabled={pendingProvider !== null}
              onClick={() => void handleSocialSignIn("google")}
              className="flex w-full items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              {pendingProvider === "google" ? "Redirecting…" : "Continue with Google"}
            </button>
          </div>
          {authError ? (
            <p
              role="alert"
              className="mt-2 rounded border border-[var(--error)]/40 bg-[var(--error)]/10 px-2 py-1 text-[11px] text-[var(--error)]"
            >
              {authError}
            </p>
          ) : null}

          <p className="mt-2 text-[10px] leading-snug text-[var(--muted)]">
            By signing in, you confirm you are 13+ (16+ in the EEA/UK) and agree
            to our{" "}
            <Link
              href="/terms"
              onClick={() => setMenuOpen(false)}
              className="text-[var(--accent)] underline-offset-2 hover:underline"
            >
              Terms
            </Link>{" "}
            and{" "}
            <Link
              href="/privacy"
              onClick={() => setMenuOpen(false)}
              className="text-[var(--accent)] underline-offset-2 hover:underline"
            >
              Privacy Policy
            </Link>
            . We store only your WPM history and duck settings — no ads, no data
            sold.
          </p>

          <div className="my-3 flex items-center gap-2 text-[10px] uppercase tracking-wider text-[var(--muted)]">
            <span className="h-px flex-1 bg-[var(--border)]" aria-hidden="true" />
            <span>or with email</span>
            <span className="h-px flex-1 bg-[var(--border)]" aria-hidden="true" />
          </div>

          <EmailAuthForm
            compact
            onSuccess={() => setMenuOpen(false)}
            onNavigate={() => setMenuOpen(false)}
          />
        </div>
      ) : null}
    </div>
  );
}
