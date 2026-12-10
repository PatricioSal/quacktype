import { getDb, hasDatabaseUrl } from "@/db";
import { handleGetPublicPlayer } from "@/lib/players-service";
import { enforceRateLimit } from "@/lib/rate-limit";
import { extractClientIp, jsonNoStore } from "@/lib/request-guards";
import { withRouteErrorBoundary } from "@/lib/route-boundary";

const PLAYER_PROFILE_LIMIT = 60;
const PLAYER_PROFILE_WINDOW_MS = 60_000;

export const GET = withRouteErrorBoundary(
  async (
    request: Request,
    context: { params: Promise<{ userId: string }> },
  ) => {
    const db = hasDatabaseUrl() ? getDb() : null;
    const clientIp = extractClientIp(request.headers);
    const rateLimitError = await enforceRateLimit(
      db,
      `api:players:profile:${clientIp}`,
      PLAYER_PROFILE_LIMIT,
      PLAYER_PROFILE_WINDOW_MS,
    );
    if (rateLimitError) {
      return rateLimitError;
    }

    const { userId } = await context.params;
    const result = await handleGetPublicPlayer(userId, { db });

    return jsonNoStore(result.body, { status: result.status });
  },
);
