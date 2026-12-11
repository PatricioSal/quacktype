import type { Metadata } from "next";
import Link from "next/link";
import { PageBreadcrumbs, RelatedPages } from "@/components/RelatedPages";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Changelog — QuackType Updates & Releases",
  description:
    "Dated release notes for QuackType solo typing sprints, 4-player duck races, Duck Locker cosmetics, and performance updates.",
  path: "/changelog",
});

const CHANGELOG_ENTRIES = [
  {
    date: "2026-12-11",
    title: "Clearer landing page, /vs comparisons, FAQ, and mobile arena pass",
    founderNote:
      "Surfaced the 4-player duck race preview, live room/leaderboard snapshot, explicit $0 free-in-browser offer, /pricing, /about, /faq, and 44px mobile tap targets across the arena and nav.",
  },
  {
    date: "2026-12-10",
    title: "Caret wrap stability & 60+ second timer fix",
    founderNote:
      "Fixed caret spacing near word wraps so text stays rock-steady while typing fast, and fixed elapsed timer formatting past 60 seconds.",
  },
  {
    date: "2026-12-09",
    title: "Public player profiles, mutual friends & Supporter Pack cosmetics",
    founderNote:
      "Shipped privacy-hardened /players/[userId] profiles, player search, /friends requests, custom theme builder, sound packs, and the optional $5 Supporter Pack.",
  },
  {
    date: "2026-12-08",
    title: "Live 4-player duck races on Cloudflare Durable Objects",
    founderNote:
      "Launched public matchmaking, 6-character private invite codes, 3-second countdown overlays, persistent room nav tabs, and the labeled Pacer Bot (50, 80, 110 WPM).",
  },
] as const;

export default function ChangelogPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10 sm:px-6">
      <PageBreadcrumbs
        items={[{ label: "Home", href: "/" }, { label: "Changelog" }]}
      />

      <header className="space-y-2 border-b border-[var(--border)] pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">
          Changelog · Release Log
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl">
          What shipped in QuackType
        </h1>
        <p className="text-sm text-[var(--muted)]">
          Dated updates directly from the repository — new race features,
          cosmetics, and typing-feel fixes.
        </p>
      </header>

      <ol className="space-y-4">
        {CHANGELOG_ENTRIES.map((entry) => (
          <li
            key={`${entry.date}-${entry.title}`}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5"
          >
            <time
              dateTime={entry.date}
              className="font-mono text-xs font-semibold text-[var(--accent)]"
            >
              {entry.date}
            </time>
            <h2 className="mt-1 text-base font-semibold text-[var(--text)]">
              {entry.title}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[var(--muted)] sm:text-sm">
              {entry.founderNote}
            </p>
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center gap-3 border-t border-[var(--border)] pt-6 text-xs">
        <Link
          href="/"
          className="rounded-lg bg-[var(--accent)] px-4 py-2 font-semibold text-[var(--bg)] hover:opacity-90"
        >
          Play Latest Build
        </Link>
        <Link
          href="/multiplayer"
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 font-medium text-[var(--text)] hover:border-[var(--accent)]/60 hover:text-[var(--accent)]"
        >
          Jump into a Duck Race
        </Link>
      </div>

      <RelatedPages
        links={[
          {
            href: "/",
            title: "Play Solo Sprints",
            description:
              "Try the updated caret spacing and randomized word prompts.",
          },
          {
            href: "/settings",
            title: "Duck Locker & Themes",
            description:
              "Explore custom color palettes, duck finishes, and sound packs.",
          },
          {
            href: "/leaderboard",
            title: "Global Leaderboard",
            description:
              "Check current ranked WPM Personal Bests and player profiles.",
          },
          {
            href: "/about",
            title: "About QuackType",
            description:
              "Read why Patricio (@PatricioSal) built QuackType.",
          },
        ]}
      />
    </main>
  );
}
