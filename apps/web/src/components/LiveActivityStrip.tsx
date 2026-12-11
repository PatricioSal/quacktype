import Link from "next/link";
import type { HomepageActivitySnapshot } from "@/lib/homepage-activity";

export interface LiveActivityStripProps {
  snapshot: HomepageActivitySnapshot;
}

export function LiveActivityStrip({ snapshot }: LiveActivityStripProps) {
  const { activeRacers, openRooms, totalRankedPlayers, topEntries } = snapshot;

  return (
    <section
      aria-label="Live race activity and leaderboard snapshot"
      className="mt-8 w-full max-w-4xl rounded-xl border border-[var(--border)] bg-[var(--surface)]/80 px-4 py-3.5 sm:px-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Link
          href="/multiplayer"
          className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text)] transition-colors hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${
              activeRacers > 0 ? "bg-[#22c55e]" : "bg-[var(--accent)]"
            }`}
          />
          {activeRacers > 0 ? (
            <span>
              <strong className="font-semibold tabular-nums">
                {activeRacers}
              </strong>{" "}
              {activeRacers === 1 ? "player" : "players"} racing now across{" "}
              {openRooms} open {openRooms === 1 ? "room" : "rooms"}
            </span>
          ) : (
            <span>
              Live 4-player rooms open · Pacer Bot (50–110 WPM) ready 24/7
            </span>
          )}
        </Link>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {topEntries.length > 0 ? (
            <>
              <span className="text-[var(--muted)]">
                {totalRankedPlayers} ranked players · Top Easy Solo:
              </span>
              {topEntries.map((entry) => (
                <Link
                  key={`${entry.rank}-${entry.displayName}`}
                  href="/leaderboard"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-1 font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)]"
                >
                  <span className="text-[var(--accent)]">#{entry.rank}</span>
                  <span className="max-w-[7rem] truncate">
                    {entry.displayName}
                  </span>
                  <span className="font-mono tabular-nums text-[var(--muted)]">
                    {entry.wpm} WPM
                  </span>
                </Link>
              ))}
            </>
          ) : (
            <Link
              href="/leaderboard"
              className="text-[var(--muted)] transition-colors hover:text-[var(--accent)]"
            >
              Global Leaderboard (Easy · Medium · Hard) — finish a sprint to
              post your Personal Best →
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
