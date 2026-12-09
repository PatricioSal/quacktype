import { getDb, hasDatabaseUrl } from "@/db";
import {
  getStripeClient,
  handleBillingCheckout,
  resolveBillingOrigin,
} from "@/lib/billing-service";
import { enforceRateLimit } from "@/lib/rate-limit";
import {
  assertSameOrigin,
  jsonNoStore,
  parseJsonBody,
} from "@/lib/request-guards";
import { withRouteErrorBoundary } from "@/lib/route-boundary";
import { getServerSession } from "@/lib/session";

const BILLING_CHECKOUT_LIMIT = 10;
const BILLING_CHECKOUT_WINDOW_MS = 60_000;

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
    `api:billing:checkout:${session.id}`,
    BILLING_CHECKOUT_LIMIT,
    BILLING_CHECKOUT_WINDOW_MS,
  );
  if (rateLimitError) {
    return rateLimitError;
  }

  const parsedJson = await parseJsonBody(request);
  if (!parsedJson.ok) {
    return parsedJson.response;
  }

  const result = await handleBillingCheckout(parsedJson.data, {
    db,
    stripe: getStripeClient(),
    session,
    origin: resolveBillingOrigin(request),
  });

  return jsonNoStore(result.body, { status: result.status });
});
