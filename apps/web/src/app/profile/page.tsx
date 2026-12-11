import type { Metadata } from "next";
import { ProfileView } from "@/components/ProfileView";
import { PageBreadcrumbs, RelatedPages } from "@/components/RelatedPages";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Profile, WPM Stats & Match History — QuackType",
  description:
    "Your QuackType Profile tracks lifetime WPM metrics, Personal Bests across Easy, Medium, and Hard sprints, and your last 25 matches.",
  path: "/profile",
});

export default function ProfilePage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-10 sm:px-6">
      <PageBreadcrumbs
        items={[{ label: "Home", href: "/" }, { label: "Profile" }]}
      />

      <header className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)]">
          Profile &amp; History
        </h1>
        <p className="text-sm text-[var(--muted)]">
          Your QuackType Profile is your career typing dashboard for lifetime
          WPM metrics, Personal Bests, and your last 25 matches. Manage public
          profile visibility or customize your duck anytime.
        </p>
      </header>

      <ProfileView />

      <RelatedPages
        links={[
          {
            href: "/",
            title: "Play Solo Sprints",
            description:
              "Run a ranked solo sprint to update your Personal Bests.",
          },
          {
            href: "/leaderboard",
            title: "Global Leaderboard",
            description:
              "Compare your Personal Bests against verified players worldwide.",
          },
          {
            href: "/settings",
            title: "Duck Locker & Themes",
            description:
              "Change your duck cosmetics, font size, and typing caret style.",
          },
          {
            href: "/friends",
            title: "Friends & Rivals",
            description:
              "Add mutual friends and follow each other's public WPM progress.",
          },
        ]}
      />
    </main>
  );
}
