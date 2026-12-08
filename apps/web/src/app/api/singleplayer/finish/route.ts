import { NextResponse } from "next/server";
import { getDb, hasDatabaseUrl } from "@/db";
import { enforceRateLimit } from "@/lib/rate-limit";
import { assertSameOrigin, parseJsonBody } from "@/lib/request-guards";
import { withRouteErrorBoundary } from "@/lib/route-boundary";
import { getServerSession } from "@/lib/session";
import {
  getSinglePlayerSigningSecret,
  handleSinglePlayerFinish,
} from "@/lib/singleplayer-service";

const SINGLEPLAYER_FINISH_LIMIT = 30;
const SINGLEPLAYER_FINISH_WINDOW_MS = 60_000;

export const POST = withRouteErrorBoundary(async (request: Request) => {
  const originError = assertSameOrigin(request);
  if (originError) {
    return originError;
  }

  const session = await getServerSession(request.headers);
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const db = hasDatabaseUrl() ? getDb() : null;
  const rateLimitError = await enforceRateLimit(
    db,
    `api:singleplayer:finish:${session.id}`,
    SINGLEPLAYER_FINISH_LIMIT,
    SINGLEPLAYER_FINISH_WINDOW_MS,
  );
  if (rateLimitError) {
    return rateLimitError;
  }

  const parsedJson = await parseJsonBody(request);
  if (!parsedJson.ok) {
    return parsedJson.response;
  }

  const result = await handleSinglePlayerFinish(parsedJson.data, {
    db,
    session,
    signingSecret: getSinglePlayerSigningSecret(),
  });

  return NextResponse.json(result.body, { status: result.status });
});
