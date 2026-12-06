import Link from "next/link";

/**
 * Minimalist site-wide footer with privacy/age disclosure and legal links.
 */
export function AppFooter() {
  return (
    <footer className="border-t border-[var(--border)] bg-[var(--surface)]/60">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-4 text-xs text-[var(--muted)] sm:px-6">
        <p>Guest mode stores settings locally · Accounts for ages 13+</p>

        <nav aria-label="Legal" className="flex flex-wrap items-center gap-4">
          <Link
            href="/privacy"
            className="rounded transition-colors hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            Privacy Policy
          </Link>
          <Link
            href="/terms"
            className="rounded transition-colors hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            Terms of Service
          </Link>
        </nav>
      </div>
    </footer>
  );
}
