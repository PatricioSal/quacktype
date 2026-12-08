import { NextResponse } from "next/server";
import { getDb, hasDatabaseUrl } from "@/db";
import {
  handleGetPreferences,
  handleUpdatePreferences,
} from "@/lib/preferences-service";
import { enforceRateLimit } from "@/lib/rate-limit";
import { assertSameOrigin, parseJsonBody } from "@/lib/request-guards";
import { withRouteErrorBoundary } from "@/lib/route-boundary";
import { getServerSession } from "@/lib/session";

const PREFERENCES_PUT_LIMIT = 60;
const PREFERENCES_PUT_WINDOW_MS = 60_000;

export const GET = withRouteErrorBoundary(async (request: Request) => {
  const session = await getServerSession(request.headers);
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const result = await handleGetPreferences({
    db: hasDatabaseUrl() ? getDb() : null,
    session,
  });

  return NextResponse.json(result.body, { status: result.status });
});

export const PUT = withRouteErrorBoundary(async (request: Request) => {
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
    `api:preferences:put:${session.id}`,
    PREFERENCES_PUT_LIMIT,
    PREFERENCES_PUT_WINDOW_MS,
  );
  if (rateLimitError) {
    return rateLimitError;
  }

  const parsedJson = await parseJsonBody(request);
  if (!parsedJson.ok) {
    return parsedJson.response;
  }

  const result = await handleUpdatePreferences(parsedJson.data, {
    db,
    session,
  });

  return NextResponse.json(result.body, { status: result.status });
});
