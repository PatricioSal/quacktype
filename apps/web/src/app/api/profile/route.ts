import { NextResponse } from "next/server";
import { getDb, hasDatabaseUrl } from "@/db";
import { handleGetProfile } from "@/lib/profile-service";
import { enforceRateLimit } from "@/lib/rate-limit";
import { withRouteErrorBoundary } from "@/lib/route-boundary";
import { getServerSession } from "@/lib/session";

const PROFILE_GET_LIMIT = 60;
const PROFILE_GET_WINDOW_MS = 60_000;

export const GET = withRouteErrorBoundary(async (request: Request) => {
  const session = await getServerSession(request.headers);
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const db = hasDatabaseUrl() ? getDb() : null;
  const rateLimitError = await enforceRateLimit(
    db,
    `api:profile:get:${session.id}`,
    PROFILE_GET_LIMIT,
    PROFILE_GET_WINDOW_MS,
  );
  if (rateLimitError) {
    return rateLimitError;
  }

  const result = await handleGetProfile({
    db,
    session,
  });

  return NextResponse.json(result.body, { status: result.status });
});
