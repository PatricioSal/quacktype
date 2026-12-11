import Link from "next/link";

const DEFAULT_GITHUB_REPO_URL = "https://github.com/PatricioSal/typing-game";
const FOUNDER_GITHUB_URL = "https://github.com/PatricioSal";
const BUG_REPORT_QUERY = "/issues/new?template=bug_report.yml";

export function getBugReportUrl(rawRepoUrl?: string): string {
  const trimmed = rawRepoUrl?.trim();
  if (!trimmed) {
    return `${DEFAULT_GITHUB_REPO_URL}${BUG_REPORT_QUERY}`;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return `${DEFAULT_GITHUB_REPO_URL}${BUG_REPORT_QUERY}`;
    }
    const normalized = trimmed.replace(/\/+$/, "");
    return `${normalized}${BUG_REPORT_QUERY}`;
  } catch {
    return `${DEFAULT_GITHUB_REPO_URL}${BUG_REPORT_QUERY}`;
  }
}

/**
 * Minimalist site-wide footer with free-play & privacy posture, founder attribution, and site links.
 */
export function AppFooter() {
  const bugReportUrl = getBugReportUrl(process.env.NEXT_PUBLIC_GITHUB_REPO_URL);

  return (
    <footer className="border-t border-[var(--border)] bg-[var(--surface)]/60">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-5 text-xs text-[var(--muted)] sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="space-y-1">
            <p>
              <span className="font-medium text-[var(--text)]">QuackType</span>{" "}
              · Free to play in your browser — guest mode needs no account ·{" "}
              Guest mode stores settings locally · Accounts for ages 13+
            </p>
            <p>
              We store only your WPM history and duck settings — no ads, no data
              sold (
              <Link
                href="/privacy"
                className="text-[var(--accent)] underline-offset-2 hover:underline"
              >
                read our data policy
              </Link>
              ). Built by{" "}
              <Link
                href="/about"
                className="font-medium text-[var(--text)] underline-offset-2 hover:text-[var(--accent)] hover:underline"
              >
                Patricio (@PatricioSal)
              </Link>{" "}
              —{" "}
              <a
                href={FOUNDER_GITHUB_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--accent)] underline-offset-2 hover:underline"
              >
                follow along on GitHub
              </a>
              .
            </p>
          </div>

          <nav
            aria-label="Footer"
            className="flex flex-wrap items-center gap-x-4 gap-y-1.5"
          >
            <Link
              href="/pricing"
              className="rounded transition-colors hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Pricing
            </Link>
            <Link
              href="/about"
              className="rounded transition-colors hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              About
            </Link>
            <Link
              href="/faq"
              className="rounded transition-colors hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              FAQ
            </Link>
            <Link
              href="/changelog"
              className="rounded transition-colors hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Changelog
            </Link>
            <Link
              href="/vs/typeracer"
              className="rounded transition-colors hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              vs TypeRacer
            </Link>
            <Link
              href="/vs/nitro-type"
              className="rounded transition-colors hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              vs Nitro Type
            </Link>
            <Link
              href="/support"
              className="rounded transition-colors hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Support
            </Link>
            <a
              href={bugReportUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded transition-colors hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Report a bug
            </a>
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
      </div>
    </footer>
  );
}
