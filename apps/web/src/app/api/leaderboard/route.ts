import { NextResponse } from "next/server";
import { getDb, hasDatabaseUrl } from "@/db";
import { handleGetLeaderboard } from "@/lib/leaderboard-service";
import { enforceRateLimit } from "@/lib/rate-limit";
import { extractClientIp } from "@/lib/request-guards";
import { withRouteErrorBoundary } from "@/lib/route-boundary";
import { getServerSession } from "@/lib/session";

const LEADERBOARD_GET_LIMIT = 60;
const LEADERBOARD_GET_WINDOW_MS = 60_000;

export const GET = withRouteErrorBoundary(async (request: Request) => {
  const db = hasDatabaseUrl() ? getDb() : null;
  const clientIp = extractClientIp(request.headers);
  const rateLimitError = await enforceRateLimit(
    db,
    `api:leaderboard:${clientIp}`,
    LEADERBOARD_GET_LIMIT,
    LEADERBOARD_GET_WINDOW_MS,
  );
  if (rateLimitError) {
    return rateLimitError;
  }

  const session = db
    ? await getServerSession(request.headers).catch(() => null)
    : null;

  const { searchParams } = new URL(request.url);
  const result = await handleGetLeaderboard(searchParams, { db, session });

  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
});
