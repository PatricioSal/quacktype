"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { usePreferences } from "@/components/PreferencesProvider";
import { EmailAuthForm } from "@/components/EmailAuthForm";
import { signIn, signOut, useAuthSession } from "@/lib/auth-client";

export function AuthMenu() {
  const pathname = usePathname();
  const { guest } = usePreferences();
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

  async function handleSocialSignIn(provider: "github" | "google") {
    setAuthError(null);
    setPendingProvider(provider);
    try {
      const result = (await signIn.social({ provider })) as
        | { error?: { message?: string; statusText?: string } | null }
        | undefined;
      if (result?.error) {
        setAuthError(
          result.error.message ||
            result.error.statusText ||
            "Sign in failed. Please check OAuth configuration.",
        );
      }
    } catch (err) {
      setAuthError(
        err instanceof Error && err.message
          ? err.message
          : "Sign in failed. Please check your connection and try again.",
      );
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
          title="View profile and personal bests"
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <span className="max-w-[10rem] truncate">{guest.displayName}</span>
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
            .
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
