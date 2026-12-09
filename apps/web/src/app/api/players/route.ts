import { getDb, hasDatabaseUrl } from "@/db";
import { handleSearchPlayers } from "@/lib/players-service";
import { enforceRateLimit } from "@/lib/rate-limit";
import { extractClientIp, jsonNoStore } from "@/lib/request-guards";
import { withRouteErrorBoundary } from "@/lib/route-boundary";

const PLAYERS_SEARCH_LIMIT = 30;
const PLAYERS_SEARCH_WINDOW_MS = 60_000;

export const GET = withRouteErrorBoundary(async (request: Request) => {
  const db = hasDatabaseUrl() ? getDb() : null;
  const clientIp = extractClientIp(request.headers);
  const rateLimitError = await enforceRateLimit(
    db,
    `api:players:search:${clientIp}`,
    PLAYERS_SEARCH_LIMIT,
    PLAYERS_SEARCH_WINDOW_MS,
  );
  if (rateLimitError) {
    return rateLimitError;
  }

  const { searchParams } = new URL(request.url);
  const result = await handleSearchPlayers(searchParams, { db });

  return jsonNoStore(result.body, {
    status: result.status,
    headers: result.headers,
  });
});
