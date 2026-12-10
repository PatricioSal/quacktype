import { getDb, hasDatabaseUrl } from "@/db";
import {
  handleGetFriendsList,
  handleSendFriendRequest,
} from "@/lib/friends-service";
import { enforceRateLimit } from "@/lib/rate-limit";
import {
  assertSameOrigin,
  jsonNoStore,
  parseJsonBody,
} from "@/lib/request-guards";
import { withRouteErrorBoundary } from "@/lib/route-boundary";
import { getServerSession } from "@/lib/session";

const FRIENDS_GET_LIMIT = 60;
const FRIENDS_WRITE_LIMIT = 30;
const FRIENDS_WINDOW_MS = 60_000;

export const GET = withRouteErrorBoundary(async (request: Request) => {
  const session = await getServerSession(request.headers);
  if (!session) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const db = hasDatabaseUrl() ? getDb() : null;
  const rateLimitError = await enforceRateLimit(
    db,
    `api:friends:get:${session.id}`,
    FRIENDS_GET_LIMIT,
    FRIENDS_WINDOW_MS,
  );
  if (rateLimitError) {
    return rateLimitError;
  }

  const result = await handleGetFriendsList({ db, session });
  return jsonNoStore(result.body, { status: result.status });
});

export const POST = withRouteErrorBoundary(async (request: Request) => {
  const originError = assertSameOrigin(request);
  if (originError) {
    return originError;
  }

  const session = await getServerSession(request.headers);
  if (!session) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const db = hasDatabaseUrl() ? getDb() : null;
  const rateLimitError = await enforceRateLimit(
    db,
    `api:friends:write:${session.id}`,
    FRIENDS_WRITE_LIMIT,
    FRIENDS_WINDOW_MS,
  );
  if (rateLimitError) {
    return rateLimitError;
  }

  const parsedJson = await parseJsonBody(request);
  if (!parsedJson.ok) {
    return parsedJson.response;
  }

  const result = await handleSendFriendRequest(parsedJson.data, {
    db,
    session,
  });
  return jsonNoStore(result.body, { status: result.status });
});
