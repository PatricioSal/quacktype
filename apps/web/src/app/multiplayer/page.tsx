import Link from "next/link";

export default function MultiplayerPlaceholderPage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-16 sm:px-6">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8">
        <span className="inline-flex items-center rounded-full border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-3 py-1 text-xs font-medium text-[var(--accent)]">
          Phase 3 Roadmap
        </span>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight text-[var(--text)]">
          Real-Time Multiplayer Rooms
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
          Live 8-player Strict Word Lock sprints, Quick Play matchmaking, public lobby
          browsing, 6-character private invite rooms, and the solo Pacer Bot arrive in
          Phase 3 on Cloudflare Durable Objects.
        </p>

        <ul className="mt-6 grid gap-2 text-sm text-[var(--muted)] sm:grid-cols-2">
          <li className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2.5">
            Max 8 racers per room with live progress bars
          </li>
          <li className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2.5">
            Strict Word Lock typo enforcement
          </li>
          <li className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2.5">
            Public Quick Play &amp; private 6-char codes
          </li>
          <li className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2.5">
            Optional unranked Pacer Bot for solo demos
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
