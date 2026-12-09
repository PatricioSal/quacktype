import type { Metadata } from "next";
import { ProfileView } from "@/components/ProfileView";

export const metadata: Metadata = {
  title: "Profile & Duck Locker — QuackType",
  description:
    "View your lifetime typing stats, Personal Bests, rolling 25-match history, and Duck Locker cosmetics on QuackType.",
};

export default function ProfilePage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-10 sm:px-6">
      <header className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)]">
          Profile &amp; Duck Locker
        </h1>
        <p className="text-sm text-[var(--muted)]">
          Your career typing metrics, Personal Bests, recent matches, and
          theme-independent Duck Locker.
        </p>
      </header>

      <ProfileView />
    </main>
  );
}
