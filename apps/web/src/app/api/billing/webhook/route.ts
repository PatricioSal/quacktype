import { getDb, hasDatabaseUrl } from "@/db";
import {
  getStripeClient,
  getStripeWebhookSecret,
  handleBillingWebhook,
} from "@/lib/billing-service";
import { jsonNoStore } from "@/lib/request-guards";
import { withRouteErrorBoundary } from "@/lib/route-boundary";

const MAX_WEBHOOK_BODY_BYTES = 262_144;

export const POST = withRouteErrorBoundary(async (request: Request) => {
  const rawContentLength = request.headers.get("content-length");
  if (rawContentLength !== null) {
    const declaredBytes = Number(rawContentLength);
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_WEBHOOK_BODY_BYTES) {
      return jsonNoStore({ error: "PAYLOAD_TOO_LARGE" }, { status: 413 });
    }
  }

  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > MAX_WEBHOOK_BODY_BYTES) {
    return jsonNoStore({ error: "PAYLOAD_TOO_LARGE" }, { status: 413 });
  }

  const signature = request.headers.get("stripe-signature");

  const result = await handleBillingWebhook(rawBody, signature, {
    db: hasDatabaseUrl() ? getDb() : null,
    stripe: getStripeClient(),
    webhookSecret: getStripeWebhookSecret(),
  });

  return jsonNoStore(result.body, { status: result.status });
});
