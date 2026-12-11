import type { Metadata } from "next";
import Link from "next/link";
import { PageBreadcrumbs, RelatedPages } from "@/components/RelatedPages";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Pricing: Free Typing Game & $5 Supporter Pack — QuackType",
  description:
    "QuackType is free to play in your browser with no account needed. Compare Guest ($0), Free Account ($0), and the optional $5 Supporter Pack.",
  path: "/pricing",
});

const COMPARISON_ROWS = [
  {
    feature: "Solo sprints (Easy 30w · Medium 45w · Hard passage)",
    guest: "Included ($0)",
    account: "Included ($0)",
    supporter: "Included",
  },
  {
    feature: "Live 4-player duck races & private 6-char lobbies",
    guest: "Included ($0)",
    account: "Included ($0)",
    supporter: "Included",
  },
  {
    feature: "Pacer Bot (50, 80, 110 WPM)",
    guest: "Included ($0)",
    account: "Included ($0)",
    supporter: "Included",
  },
  {
    feature: "Global Leaderboard & Personal Bests",
    guest: "Unranked only",
    account: "Ranked & saved",
    supporter: "Ranked & saved",
  },
  {
    feature: "25-match history & mutual friends",
    guest: "—",
    account: "Included ($0)",
    supporter: "Included",
  },
  {
    feature: "Skill-unlocked 150 WPM Cyber Duck",
    guest: "—",
    account: "Included ($0)",
    supporter: "Included",
  },
  {
    feature: "5 built-in themes & standard duck cosmetics",
    guest: "Local storage",
    account: "Synced across devices",
    supporter: "Synced across devices",
  },
  {
    feature: "Custom theme builder & 5 modular layout controls",
    guest: "—",
    account: "—",
    supporter: "Included ($5 once)",
  },
  {
    feature: "Supporter duck finishes, trails, frames & 4 sound packs",
    guest: "—",
    account: "—",
    supporter: "Included ($5 once)",
  },
] as const;

export default function PricingPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-10 sm:px-6">
      <PageBreadcrumbs
        items={[{ label: "Home", href: "/" }, { label: "Pricing" }]}
      />

      <header className="space-y-2 border-b border-[var(--border)] pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">
          Pricing · $0 Free in Browser
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl">
          Free to play in your browser — no signup wall, no pay-to-win
        </h1>
        <p className="max-w-2xl text-sm text-[var(--muted)]">
          Every gameplay mode, leaderboard spot, and the 150 WPM Cyber Duck are
          $0 forever. Optional Supporter Pack cosmetics are a one-time $5
          unlock — never a recurring subscription.
        </p>
      </header>

      <section
        aria-label="Plan tiers"
        className="grid gap-5 md:grid-cols-3"
      >
        <div className="flex flex-col justify-between gap-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="space-y-2">
            <h2 className="text-base font-bold text-[var(--text)]">
              Guest Mode
            </h2>
            <p className="text-2xl font-bold tabular-nums text-[var(--accent)]">
              $0{" "}
              <span className="text-xs font-normal text-[var(--muted)]">
                · no account needed
              </span>
            </p>
            <p className="text-xs leading-relaxed text-[var(--muted)]">
              Start typing the moment the page loads. Race in solo sprints or
              4-player rooms with preferences stored locally in your browser.
            </p>
          </div>
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)]"
          >
            Start Solo Sprint
          </Link>
        </div>

        <div className="flex flex-col justify-between gap-5 rounded-2xl border border-[var(--accent)]/55 bg-[var(--surface)] p-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[var(--text)]">
                Free Account
              </h2>
              <span className="rounded-full bg-[var(--accent)]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                Recommended
              </span>
            </div>
            <p className="text-2xl font-bold tabular-nums text-[var(--accent)]">
              $0{" "}
              <span className="text-xs font-normal text-[var(--muted)]">
                · free forever (ages 13+)
              </span>
            </p>
            <p className="text-xs leading-relaxed text-[var(--muted)]">
              Save verified Personal Bests to the Global Leaderboard, add mutual
              friends, view 25-match history, and unlock the 150 WPM Cyber Duck.
            </p>
          </div>
          <Link
            href="/profile"
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90"
          >
            Create Free Account
          </Link>
        </div>

        <div className="flex flex-col justify-between gap-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="space-y-2">
            <h2 className="text-base font-bold text-[var(--text)]">
              Optional Supporter Pack
            </h2>
            <p className="text-2xl font-bold tabular-nums text-[var(--accent)]">
              $5{" "}
              <span className="text-xs font-normal text-[var(--muted)]">
                once · vs $2.99/mo or $12/yr elsewhere
              </span>
            </p>
            <p className="text-xs leading-relaxed text-[var(--muted)]">
              One-time cosmetic unlock (or reach $5 in voluntary tips) for
              custom themes, modular layouts, Supporter duck finishes, and sound
              packs.
            </p>
          </div>
          <Link
            href="/support"
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)]"
          >
            View Supporter Perks
          </Link>
        </div>
      </section>

      <section aria-labelledby="pricing-comparison-heading" className="space-y-3">
        <h2
          id="pricing-comparison-heading"
          className="text-lg font-semibold text-[var(--text)]"
        >
          What is included at each level
        </h2>
        <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="border-b border-[var(--border)] bg-[var(--surface-alt)]/60 text-[var(--muted)]">
              <tr>
                <th className="px-4 py-3 font-semibold">Feature</th>
                <th className="px-4 py-3 font-semibold">Guest ($0)</th>
                <th className="px-4 py-3 font-semibold text-[var(--accent)]">
                  Free Account ($0)
                </th>
                <th className="px-4 py-3 font-semibold">
                  Supporter Pack ($5 once)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-[var(--text)]">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.feature}>
                  <td className="px-4 py-3 font-medium">{row.feature}</td>
                  <td className="px-4 py-3 text-[var(--muted)]">{row.guest}</td>
                  <td className="px-4 py-3 font-medium">{row.account}</td>
                  <td className="px-4 py-3 text-[var(--muted)]">
                    {row.supporter}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <RelatedPages
        links={[
          {
            href: "/",
            title: "Play Solo Sprints ($0)",
            description:
              "Start typing 30-word randomized prompts with zero signup.",
          },
          {
            href: "/multiplayer",
            title: "Race 4-Player Lobbies ($0)",
            description:
              "Join public matchmaking or invite friends with a 6-char code.",
          },
          {
            href: "/support",
            title: "Optional Supporter Pack",
            description:
              "Unlock custom color themes, modular layouts, and duck trails.",
          },
          {
            href: "/faq",
            title: "Read Free-Play FAQ",
            description:
              "See what is free forever and how 13+ accounts protect privacy.",
          },
        ]}
      />
    </main>
  );
}
