import type { Metadata } from "next";
import { LeaderboardView } from "@/components/LeaderboardView";
import { PlayerSearchBar } from "@/components/PlayerSearchBar";

export const metadata: Metadata = {
  title: "Global Leaderboard — QuackType",
  description:
    "Live Global Leaderboard of ranked Personal Bests across Easy, Medium, and Hard Solo and Multiplayer sprints on QuackType.",
};

export default function LeaderboardPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-10 sm:px-6">
      <header className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)]">
          Global Leaderboard
        </h1>
        <p className="text-sm text-[var(--muted)]">
          Verified ranked sprints across Solo and Multiplayer (minimum 85.0%
          accuracy, server-verified).
        </p>
      </header>

      <PlayerSearchBar />
      <LeaderboardView />
    </main>
  );
}
