import { NextResponse } from "next/server";
import { getDb, hasDatabaseUrl } from "@/db";
import { enforceRateLimit } from "@/lib/rate-limit";
import { isCyberDuckUnlocked } from "@/lib/preferences-service";
import {
  getRealtimeJwtSecret,
  handleRealtimeTokenRequest,
} from "@/lib/realtime-token-service";
import { assertSameOrigin } from "@/lib/request-guards";
import { withRouteErrorBoundary } from "@/lib/route-boundary";
import { getServerSession } from "@/lib/session";

const REALTIME_TOKEN_LIMIT = 30;
const REALTIME_TOKEN_WINDOW_MS = 60_000;

export const POST = withRouteErrorBoundary(async (request: Request) => {
  const originError = assertSameOrigin(request);
  if (originError) {
    return originError;
  }

  const session = await getServerSession(request.headers);
  if (!session) {
    return NextResponse.json(
      { error: "UNAUTHORIZED" },
      {
        status: 401,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }

  const db = hasDatabaseUrl() ? getDb() : null;
  const rateLimitError = await enforceRateLimit(
    db,
    `api:realtime:token:${session.id}`,
    REALTIME_TOKEN_LIMIT,
    REALTIME_TOKEN_WINDOW_MS,
  );
  if (rateLimitError) {
    return rateLimitError;
  }

  const cyberDuckUnlocked = db
    ? await isCyberDuckUnlocked(db, session.id)
    : false;

  const result = await handleRealtimeTokenRequest({
    session,
    jwtSecret: getRealtimeJwtSecret(),
    cyberDuckUnlocked,
  });

  return NextResponse.json(result.body, {
    status: result.status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
});
