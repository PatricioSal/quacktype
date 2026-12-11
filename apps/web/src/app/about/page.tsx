import type { Metadata } from "next";
import Link from "next/link";
import { PageBreadcrumbs, RelatedPages } from "@/components/RelatedPages";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "About QuackType — Built by Patricio (@PatricioSal)",
  description:
    "Why QuackType exists, who built it, how live 4-player duck races and Strict Word Lock work, and who the site is built for.",
  path: "/about",
});

export default function AboutPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10 sm:px-6">
      <PageBreadcrumbs
        items={[{ label: "Home", href: "/" }, { label: "About" }]}
      />

      <header className="space-y-2 border-b border-[var(--border)] pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">
          About · Indie Builder
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl">
          Why I built QuackType
        </h1>
        <p className="text-sm leading-relaxed text-[var(--muted)]">
          QuackType started from a straightforward frustration: solo typing
          tests give you clean telemetry but feel lonely once you plateau, while
          older multiplayer racers loop the same memorized quotes behind ads and
          cluttered lobbies.
        </p>
      </header>

      <section
        aria-labelledby="founder-card-heading"
        className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <h2
              id="founder-card-heading"
              className="text-base font-bold text-[var(--text)]"
            >
              Built by Patricio (@PatricioSal)
            </h2>
            <p className="text-xs leading-relaxed text-[var(--muted)]">
              Independent developer building fast, keyboard-first web apps.
              QuackType is open-source under the MIT license and runs on Next.js
              16, Neon Postgres, and Cloudflare Durable Objects for sub-second
              4-player WebSocket races.
            </p>
            {/* Founder photo / X / LinkedIn links can be added here once provided by the founder. */}
            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
              <a
                href="https://github.com/PatricioSal"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-[var(--accent)] underline-offset-2 hover:underline"
              >
                GitHub (@PatricioSal) →
              </a>
              <a
                href="https://github.com/PatricioSal/quacktype"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-[var(--text)] underline-offset-2 hover:text-[var(--accent)] hover:underline"
              >
                Source repository →
              </a>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="scope-honesty-heading" className="space-y-3">
        <h2
          id="scope-honesty-heading"
          className="text-lg font-semibold text-[var(--text)]"
        >
          Who QuackType is for (and who it is not for)
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs leading-relaxed">
            <p className="font-semibold text-[var(--text)]">Built for</p>
            <ul className="mt-2 list-disc space-y-1.5 pl-4 text-[var(--muted)]">
              <li>
                Typists measuring real WPM and accuracy on fresh randomized
                word and passage prompts.
              </li>
              <li>
                Friends jumping into quick 6-character private lobbies or live
                4-player duck races without a signup wall.
              </li>
              <li>
                Competitors chasing verified Personal Bests and the 150 WPM
                Cyber Duck unlock.
              </li>
            </ul>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs leading-relaxed">
            <p className="font-semibold text-[var(--text)]">Not built for</p>
            <ul className="mt-2 list-disc space-y-1.5 pl-4 text-[var(--muted)]">
              <li>
                School districts or classrooms looking for a teacher roster,
                assignments, or grading portal.
              </li>
              <li>
                Casual mobile word-puzzle players — QuackType is built around
                keyboard-first WPM speed and Strict Word Lock accuracy.
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section className="flex flex-wrap items-center gap-3 border-t border-[var(--border)] pt-6 text-xs">
        <Link
          href="/changelog"
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 font-medium text-[var(--text)] hover:border-[var(--accent)]/60 hover:text-[var(--accent)]"
        >
          Read Changelog →
        </Link>
        <Link
          href="/faq"
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 font-medium text-[var(--text)] hover:border-[var(--accent)]/60 hover:text-[var(--accent)]"
        >
          Read FAQ →
        </Link>
        <Link
          href="/"
          className="rounded-lg bg-[var(--accent)] px-3.5 py-2 font-semibold text-[var(--bg)] hover:opacity-90"
        >
          Play a Solo Sprint
        </Link>
      </section>

      <RelatedPages
        links={[
          {
            href: "/multiplayer",
            title: "Live 4-Player Duck Races",
            description:
              "Try Quick Play, private lobbies, or the 50-110 WPM Pacer Bot.",
          },
          {
            href: "/leaderboard",
            title: "Global Leaderboard",
            description:
              "Browse server-verified Personal Bests across all difficulties.",
          },
          {
            href: "/vs/typeracer",
            title: "QuackType vs TypeRacer",
            description:
              "Compare randomized word sprints against recurring quote races.",
          },
          {
            href: "/pricing",
            title: "Free Forever & Supporter Pack",
            description:
              "Review what is $0 in browser vs optional cosmetic perks.",
          },
        ]}
      />
    </main>
  );
}
