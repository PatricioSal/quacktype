import type { Metadata } from "next";
import { normalizeRoomCode } from "@typing-game/shared";
import { RoomRouteActivator } from "@/components/RoomRouteActivator";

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

  return <RoomRouteActivator roomCode={normalized} />;
}
