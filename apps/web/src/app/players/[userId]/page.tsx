import type { Metadata } from "next";
import { PublicProfileView } from "@/components/PublicProfileView";

export const metadata: Metadata = {
  title: "Player Profile — QuackType",
  description:
    "Public player profile, personal bests, and recent public match history on QuackType.",
  robots: {
    index: false,
    follow: false,
  },
};

function decodePlayerId(rawSegment: string): string {
  try {
    return decodeURIComponent(rawSegment);
  } catch {
    return rawSegment;
  }
}

export default async function PublicPlayerPage({
  params,
}: {
  params: Promise<{ userId: string }>;
}) {
  const { userId } = await params;
  const decodedUserId = decodePlayerId(userId);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-10 sm:px-6">
      <PublicProfileView userId={decodedUserId} />
    </main>
  );
}
