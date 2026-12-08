import type { Metadata } from "next";
import { MultiplayerLobby } from "@/components/MultiplayerLobby";

export const metadata: Metadata = {
  title: "Multiplayer Lobby — Typing Arena",
  description:
    "Join live 4-player Strict Word Lock typing sprints via Quick Play, open public rooms, or 6-character private invite codes.",
};

export default function MultiplayerPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-10 sm:px-6">
      <header className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text)]">
          Multiplayer Lobby
        </h1>
        <p className="text-sm text-[var(--muted)]">
          Race up to 4 players in real-time Strict Word Lock sprints — jump into
          Quick Play, create a private room, or join by 6-character code. No
          account required.
        </p>
      </header>

      <MultiplayerLobby />
    </main>
  );
}
