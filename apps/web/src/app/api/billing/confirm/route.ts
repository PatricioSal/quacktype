import { BillingConfirmRequestSchema } from "@typing-game/shared";
import { getDb, hasDatabaseUrl } from "@/db";
import { getStripeClient, handleBillingConfirm } from "@/lib/billing-service";
import { enforceRateLimit } from "@/lib/rate-limit";
import {
  assertSameOrigin,
  jsonNoStore,
  parseJsonBody,
} from "@/lib/request-guards";
import { withRouteErrorBoundary } from "@/lib/route-boundary";
import { getServerSession } from "@/lib/session";

const BILLING_CONFIRM_LIMIT = 20;
const BILLING_CONFIRM_WINDOW_MS = 60_000;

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
    `api:billing:confirm:${session.id}`,
    BILLING_CONFIRM_LIMIT,
    BILLING_CONFIRM_WINDOW_MS,
  );
  if (rateLimitError) {
    return rateLimitError;
  }

  const parsedJson = await parseJsonBody(request);
  if (!parsedJson.ok) {
    return parsedJson.response;
  }

  const parsedBody = BillingConfirmRequestSchema.safeParse(parsedJson.data);
  if (!parsedBody.success) {
    return jsonNoStore({ error: "INVALID_SESSION_ID" }, { status: 400 });
  }

  const result = await handleBillingConfirm(parsedBody.data.sessionId, {
    db,
    stripe: getStripeClient(),
    session,
    request,
  });

  return jsonNoStore(result.body, { status: result.status });
});
