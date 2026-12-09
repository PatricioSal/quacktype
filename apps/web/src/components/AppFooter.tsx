import Link from "next/link";

const DEFAULT_GITHUB_REPO_URL = "https://github.com/PatricioSal/typing-game";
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
 * Minimalist site-wide footer with privacy/age disclosure, bug report, and legal links.
 */
export function AppFooter() {
  const bugReportUrl = getBugReportUrl(process.env.NEXT_PUBLIC_GITHUB_REPO_URL);

  return (
    <footer className="border-t border-[var(--border)] bg-[var(--surface)]/60">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-4 text-xs text-[var(--muted)] sm:px-6">
        <p>
          <span className="font-medium text-[var(--text)]">QuackType</span> ·{" "}
          Guest mode stores settings locally · Accounts for ages 13+
        </p>

        <nav aria-label="Footer" className="flex flex-wrap items-center gap-4">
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
    </footer>
  );
}
