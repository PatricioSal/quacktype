import type { Metadata } from "next";
import { MultiplayerLobby } from "@/components/MultiplayerLobby";
import { PageBreadcrumbs, RelatedPages } from "@/components/RelatedPages";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Multiplayer Duck Races & Live Lobbies — QuackType",
  description:
    "QuackType Multiplayer is a live 4-player duck racing lobby for real-time Strict Word Lock sprints, private rooms, and Pacer Bot practice.",
  path: "/multiplayer",
});

export default function MultiplayerPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-10 sm:px-6">
      <PageBreadcrumbs
        items={[{ label: "Home", href: "/" }, { label: "Multiplayer" }]}
      />

      <header className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)]">
          Multiplayer Lobby
        </h1>
        <p className="text-sm text-[var(--muted)]">
          QuackType Multiplayer is a live 4-player duck racing lobby for
          real-time Strict Word Lock sprints. Join Quick Play, create a
          6-character private room, or race the Pacer Bot with no account
          needed.
        </p>
      </header>

      <MultiplayerLobby />

      <RelatedPages
        links={[
          {
            href: "/",
            title: "Play Solo Sprints",
            description:
              "Warm up on 30-word randomized prompts with live WPM and accuracy.",
          },
          {
            href: "/leaderboard",
            title: "Global Leaderboard",
            description:
              "Check top ranked WPM scores across Solo and Multiplayer modes.",
          },
          {
            href: "/settings",
            title: "Customize Your Duck",
            description:
              "Pick your duck finish, accessory, trail, and typing theme.",
          },
          {
            href: "/faq",
            title: "Read Race & Bot FAQ",
            description:
              "Learn how live human lobbies and the Pacer Bot work.",
          },
        ]}
      />
    </main>
  );
}
