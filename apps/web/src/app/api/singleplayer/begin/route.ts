import { NextResponse } from "next/server";
import { getDb, hasDatabaseUrl } from "@/db";
import { enforceRateLimit } from "@/lib/rate-limit";
import { assertSameOrigin, parseJsonBody } from "@/lib/request-guards";
import { withRouteErrorBoundary } from "@/lib/route-boundary";
import { getServerSession } from "@/lib/session";
import {
  getSinglePlayerSigningSecret,
  handleSinglePlayerBegin,
} from "@/lib/singleplayer-service";

const SINGLEPLAYER_BEGIN_LIMIT = 30;
const SINGLEPLAYER_BEGIN_WINDOW_MS = 60_000;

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
    `api:singleplayer:begin:${session.id}`,
    SINGLEPLAYER_BEGIN_LIMIT,
    SINGLEPLAYER_BEGIN_WINDOW_MS,
  );
  if (rateLimitError) {
    return rateLimitError;
  }

  const parsedJson = await parseJsonBody(request);
  if (!parsedJson.ok) {
    return parsedJson.response;
  }

  const result = await handleSinglePlayerBegin(parsedJson.data, {
    session,
    signingSecret: getSinglePlayerSigningSecret(),
  });

  return NextResponse.json(result.body, { status: result.status });
});
