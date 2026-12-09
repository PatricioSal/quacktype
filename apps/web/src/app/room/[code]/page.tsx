import type { Metadata } from "next";
import { normalizeRoomCode } from "@typing-game/shared";
import { MultiplayerRoom } from "@/components/MultiplayerRoom";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const normalized = normalizeRoomCode(code);
  return {
    title: `Room ${normalized} — Typing Arena`,
    description:
      "Live 4-player Strict Word Lock multiplayer typing sprint with real-time progress tracking.",
  };
}

export default async function RoomPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const normalized = normalizeRoomCode(code);

  return (
    <main className="mx-auto flex w-full flex-1 flex-col px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="sr-only">Multiplayer Race Room {normalized}</h1>
      <MultiplayerRoom roomCode={normalized} />
    </main>
  );
}
