import type { Metadata } from "next";
import { LeaderboardView } from "@/components/LeaderboardView";
import { PlayerSearchBar } from "@/components/PlayerSearchBar";
import { PageBreadcrumbs, RelatedPages } from "@/components/RelatedPages";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Global WPM Leaderboard & Personal Bests — QuackType",
  description:
    "The QuackType Global Leaderboard ranks verified Personal Bests across Easy, Medium, and Hard Solo and Multiplayer sprints.",
  path: "/leaderboard",
});

export default function LeaderboardPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-10 sm:px-6">
      <PageBreadcrumbs
        items={[{ label: "Home", href: "/" }, { label: "Leaderboard" }]}
      />

      <header className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)]">
          Global Leaderboard
        </h1>
        <p className="text-sm text-[var(--muted)]">
          The QuackType Global Leaderboard is a live ranking of verified
          Personal Bests across Solo and Multiplayer sprints. Every ranked score
          is server-verified with at least 85.0% accuracy.
        </p>
      </header>

      <PlayerSearchBar />
      <LeaderboardView />

      <RelatedPages
        links={[
          {
            href: "/",
            title: "Play Solo Sprints",
            description:
              "Start a ranked Easy, Medium, or Hard sprint to post your Personal Best.",
          },
          {
            href: "/multiplayer",
            title: "Join Multiplayer Races",
            description:
              "Compete in live 4-player duck races to earn Multiplayer rankings.",
          },
          {
            href: "/profile",
            title: "View Career Profile",
            description:
              "Inspect your lifetime WPM metrics and rolling 25-match history.",
          },
          {
            href: "/pricing",
            title: "Guest vs Free Account",
            description:
              "See what a free account unlocks for ranked leaderboard tracking.",
          },
        ]}
      />
    </main>
  );
}
