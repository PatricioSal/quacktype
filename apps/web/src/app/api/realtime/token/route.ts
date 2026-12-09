import { resolveDisplayedBadge } from "@typing-game/shared";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, hasDatabaseUrl } from "@/db";
import { userPreferences, users } from "@/db/schema";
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

  let cyberDuckUnlocked = false;
  let effectiveSession = session;
  let badge = resolveDisplayedBadge({
    plan: session.plan,
    role: session.role,
    isDonor: false,
  });

  if (db) {
    const [[userRow], [prefRow], unlocked] = await Promise.all([
      db
        .select({
          plan: users.plan,
          role: users.role,
          donatedAt: users.donatedAt,
        })
        .from(users)
        .where(eq(users.id, session.id))
        .limit(1),
      db
        .select({ visualSettings: userPreferences.visualSettings })
        .from(userPreferences)
        .where(eq(userPreferences.userId, session.id))
        .limit(1),
      isCyberDuckUnlocked(db, session.id),
    ]);

    cyberDuckUnlocked = unlocked;
    if (userRow) {
      const plan = userRow.plan === "pro" ? "pro" : "free";
      const role = userRow.role === "admin" ? "admin" : "user";
      effectiveSession = { ...session, plan, role };
      badge = resolveDisplayedBadge({
        plan,
        role,
        isDonor: userRow.donatedAt !== null,
        preference: prefRow?.visualSettings?.badgePreference,
      });
    }
  }

  const result = await handleRealtimeTokenRequest({
    session: effectiveSession,
    jwtSecret: getRealtimeJwtSecret(),
    cyberDuckUnlocked,
    badge,
  });

  return NextResponse.json(result.body, {
    status: result.status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
});
