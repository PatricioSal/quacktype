import type { Metadata } from "next";
import { ProfileView } from "@/components/ProfileView";

export const metadata: Metadata = {
  title: "Profile & Match History — QuackType",
  description:
    "View your lifetime typing stats, Personal Bests across Easy, Medium, and Hard sprints, and rolling 25-match history on QuackType.",
};

export default function ProfilePage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-10 sm:px-6">
      <header className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)]">
          Profile &amp; History
        </h1>
        <p className="text-sm text-[var(--muted)]">
          Your career typing metrics, Personal Bests, and rolling 25-match
          history.
        </p>
      </header>

      <ProfileView />
    </main>
  );
}
