import Link from "next/link";

export default function LeaderboardPlaceholderPage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-16 sm:px-6">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8">
        <span className="inline-flex items-center rounded-full border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-3 py-1 text-xs font-medium text-[var(--accent)]">
          Phase 2 Roadmap
        </span>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight text-[var(--text)]">
          Global Leaderboard
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
          Ranked Personal Bests across Easy, Medium, and Hard sprints (with server-signed
          settlement, an 85% accuracy floor, and bounded storage) arrive in Phase 2 with
          PostgreSQL and OAuth accounts.
        </p>

        <ul className="mt-6 grid gap-2 text-sm text-[var(--muted)] sm:grid-cols-2">
          <li className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2.5">
            Filtered by difficulty &amp; mode (Solo / Multiplayer)
          </li>
          <li className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2.5">
            Bounded Personal Best rows (max 6 per user)
          </li>
          <li className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2.5">
            85.00% minimum accuracy for ranked placement
          </li>
          <li className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2.5">
            Deterministic Net WPM tenths tie-breaking
          </li>
        </ul>

        <div className="mt-8">
          <Link
            href="/"
            className="inline-flex items-center rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--bg)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            Back to Solo Sprint
          </Link>
        </div>
      </div>
    </main>
  );
}
