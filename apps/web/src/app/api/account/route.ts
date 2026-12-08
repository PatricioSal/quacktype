import { NextResponse } from "next/server";
import { getDb, hasDatabaseUrl } from "@/db";
import { handleDeleteAccount } from "@/lib/account-service";
import { getExpiredSessionCookieHeaders } from "@/lib/auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { assertSameOrigin, parseJsonBody } from "@/lib/request-guards";
import { withRouteErrorBoundary } from "@/lib/route-boundary";
import { getServerSession } from "@/lib/session";

const ACCOUNT_DELETE_LIMIT = 5;
const ACCOUNT_DELETE_WINDOW_MS = 60 * 60 * 1000;

export const DELETE = withRouteErrorBoundary(async (request: Request) => {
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
    `api:account:delete:${session.id}`,
    ACCOUNT_DELETE_LIMIT,
    ACCOUNT_DELETE_WINDOW_MS,
  );
  if (rateLimitError) {
    return rateLimitError;
  }

  const parsedJson = await parseJsonBody(request);
  if (!parsedJson.ok) {
    return parsedJson.response;
  }
  const rawBody = parsedJson.data;

  const confirmation =
    typeof rawBody === "object" &&
    rawBody !== null &&
    !Array.isArray(rawBody) &&
    "confirmation" in rawBody
      ? (rawBody as { confirmation?: unknown }).confirmation
      : undefined;

  const result = await handleDeleteAccount({
    db,
    session,
    confirmation,
  });

  const response = NextResponse.json(result.body, { status: result.status });
  if (result.status === 200) {
    for (const cookieHeader of getExpiredSessionCookieHeaders()) {
      response.headers.append("Set-Cookie", cookieHeader);
    }
  }
  return response;
});
