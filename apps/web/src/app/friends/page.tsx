import type { Metadata } from "next";
import { FriendsView } from "@/components/FriendsView";
import { PageBreadcrumbs } from "@/components/RelatedPages";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Friends & Typing Rivals — QuackType",
  description:
    "Manage your QuackType friends, incoming friend requests, and discover players to race.",
  path: "/friends",
  robots: {
    index: false,
    follow: false,
  },
});

export default function FriendsPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-10 sm:px-6">
      <PageBreadcrumbs
        items={[{ label: "Home", href: "/" }, { label: "Friends" }]}
      />

      <header className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)]">
          Friends
        </h1>
        <p className="text-sm text-[var(--muted)]">
          Find players, manage friend requests, and follow your rivals&apos;
          sprints.
        </p>
      </header>

      <FriendsView />
    </main>
  );
}
