import {
  BillingCheckoutRequestSchema,
  SUPPORTER_PACK_PRICE_CENTS,
  type BillingCheckoutResponse,
  type BillingConfirmResponse,
  type Plan,
} from "@typing-game/shared";
import { eq } from "drizzle-orm";
import Stripe from "stripe";
import { isStaticTestMode, type AppDatabase } from "../db";
import { payments, users } from "../db/schema";
import {
  trackServerPaymentCompleted,
  trackServerPaymentRefunded,
} from "./analytics-server";
import {
  buildTrustedOrigins,
  resolveAuthBaseUrl,
  type AuthEnv,
} from "./auth";
import type { AuthenticatedUser } from "./session";

export interface StripeCheckoutSessionLike {
  id: string;
  url?: string | null;
  payment_status?: string | null;
  amount_total?: number | null;
  currency?: string | null;
  customer?: string | { id: string } | null;
  payment_intent?: string | { id: string } | null;
  metadata?: Record<string, string> | null;
}

export interface StripeChargeLike {
  id: string;
  amount?: number | null;
  amount_refunded?: number | null;
  refunded?: boolean | null;
  payment_intent?: string | { id: string } | null;
}

export interface StripeEventLike {
  id: string;
  type: string;
  data: {
    object: unknown;
  };
}

export interface BillingStripeClient {
  checkout: {
    sessions: {
      create: (
        params: Stripe.Checkout.SessionCreateParams,
      ) => Promise<StripeCheckoutSessionLike>;
      retrieve: (id: string) => Promise<StripeCheckoutSessionLike>;
    };
  };
  webhooks: {
    constructEvent: (
      payload: string | Buffer,
      header: string,
      secret: string,
    ) => StripeEventLike;
  };
}

export type BillingSessionIdentity = Pick<AuthenticatedUser, "id" | "email">;

export interface BillingServiceDeps {
  db: AppDatabase | null;
  stripe: BillingStripeClient | null;
  session?: BillingSessionIdentity | null;
  origin?: string | null;
  webhookSecret?: string | null;
  now?: Date;
  request?: Request;
}

export type BillingCheckoutServiceResult =
  | { status: 200; body: BillingCheckoutResponse }
  | {
      status: 400 | 401 | 409 | 502 | 503;
      body: { error: string };
    };

export type BillingWebhookServiceResult =
  | { status: 200; body: { received: true } }
  | { status: 400 | 503; body: { error: string } };

export type BillingConfirmServiceResult =
  | { status: 200; body: BillingConfirmResponse }
  | { status: 400 | 401 | 403 | 502 | 503; body: { error: string } };

let cachedStripeClient: { key: string; client: Stripe } | null = null;

export function isStripeConfigured(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (isStaticTestMode(env)) {
    return false;
  }
  return Boolean(env.STRIPE_SECRET_KEY?.trim());
}

export function getStripeClient(
  env: NodeJS.ProcessEnv = process.env,
): BillingStripeClient | null {
  if (isStaticTestMode(env)) {
    return null;
  }
  const key = env.STRIPE_SECRET_KEY?.trim();
  if (!key) {
    return null;
  }
  if (!cachedStripeClient || cachedStripeClient.key !== key) {
    cachedStripeClient = {
      key,
      client: new Stripe(key),
    };
  }
  return cachedStripeClient.client as unknown as BillingStripeClient;
}

export function getStripeWebhookSecret(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  if (isStaticTestMode(env)) {
    return null;
  }
  const secret = env.STRIPE_WEBHOOK_SECRET?.trim();
  return secret ? secret : null;
}

export function resolveBillingOrigin(
  request: Request,
  env: AuthEnv = process.env,
): string {
  const trustedOrigins = buildTrustedOrigins(env);
  const isTrusted = (origin: string) =>
    trustedOrigins.length === 0 || trustedOrigins.includes(origin);

  const rawOrigin = request.headers.get("origin")?.trim();
  if (rawOrigin) {
    try {
      const parsed = new URL(rawOrigin);
      if (
        (parsed.protocol === "http:" || parsed.protocol === "https:") &&
        isTrusted(parsed.origin)
      ) {
        return parsed.origin;
      }
    } catch {
      // Fall through to request URL / env.
    }
  }

  try {
    const reqUrl = new URL(request.url);
    if (
      (reqUrl.protocol === "http:" || reqUrl.protocol === "https:") &&
      isTrusted(reqUrl.origin)
    ) {
      return reqUrl.origin;
    }
  } catch {
    // Fall through to configured auth base URL.
  }

  return resolveAuthBaseUrl(env) ?? "http://localhost:3000";
}

function extractStripeId(
  value: string | { id: string } | null | undefined,
): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  if (value && typeof value.id === "string") {
    const trimmed = value.id.trim();
    return trimmed ? trimmed : null;
  }
  return null;
}

function formatUsdLabel(amountCents: number): string {
  const dollars = amountCents / 100;
  return Number.isInteger(dollars) ? `$${dollars}` : `$${dollars.toFixed(2)}`;
}

type DbTransaction = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];

/**
 * Recomputes a user's authoritative `plan`, `totalDonatedCents`, and `donatedAt`
 * from all completed rows in `payments`.
 */
export async function recomputeUserEntitlements(
  tx: DbTransaction,
  userId: string,
  now: Date = new Date(),
  opts?: { preserveExistingPro?: boolean },
): Promise<{
  plan: Plan;
  isDonor: boolean;
  totalDonatedCents: number;
}> {
  const [lockedUser] = await tx
    .select({ id: users.id, plan: users.plan })
    .from(users)
    .where(eq(users.id, userId))
    .for("update")
    .limit(1);

  if (!lockedUser) {
    return { plan: "free", isDonor: false, totalDonatedCents: 0 };
  }

  const userPayments = await tx
    .select({
      kind: payments.kind,
      amountCents: payments.amountCents,
      status: payments.status,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .where(eq(payments.userId, userId));

  const completed = userPayments.filter((p) => p.status === "completed");
  const totalDonatedCents = completed.reduce(
    (sum, p) => sum + Math.max(0, p.amountCents),
    0,
  );
  const hasSupporterPack = completed.some((p) => p.kind === "supporter_pack");
  const plan: Plan =
    (opts?.preserveExistingPro && lockedUser.plan === "pro") ||
    hasSupporterPack ||
    totalDonatedCents >= SUPPORTER_PACK_PRICE_CENTS
      ? "pro"
      : "free";
  const earliestDonation =
    completed.length > 0
      ? new Date(Math.min(...completed.map((p) => p.createdAt.getTime())))
      : null;

  await tx
    .update(users)
    .set({
      plan,
      totalDonatedCents,
      donatedAt: earliestDonation,
      updatedAt: now,
    })
    .where(eq(users.id, userId));

  return {
    plan,
    isDonor: earliestDonation !== null,
    totalDonatedCents,
  };
}

/**
 * Idempotently records a paid Stripe Checkout Session in `payments` and
 * updates the owning user's Supporter / Donor entitlements.
 */
export async function fulfillCompletedCheckoutSession(
  db: AppDatabase,
  session: StripeCheckoutSessionLike,
  now: Date = new Date(),
  request?: Request,
): Promise<{
  fulfilled: boolean;
  plan: Plan;
  isDonor: boolean;
  totalDonatedCents: number;
}> {
  if (session.payment_status !== "paid") {
    return {
      fulfilled: false,
      plan: "free",
      isDonor: false,
      totalDonatedCents: 0,
    };
  }

  const userId = session.metadata?.userId?.trim();
  const kindRaw = session.metadata?.kind?.trim();
  const kind =
    kindRaw === "supporter_pack" || kindRaw === "tip" ? kindRaw : null;
  const amountCents =
    typeof session.amount_total === "number" &&
    Number.isFinite(session.amount_total)
      ? Math.trunc(session.amount_total)
      : 0;

  if (!userId || !kind || amountCents <= 0) {
    return {
      fulfilled: false,
      plan: "free",
      isDonor: false,
      totalDonatedCents: 0,
    };
  }

  const paymentIntentId = extractStripeId(session.payment_intent);
  const customerId = extractStripeId(session.customer);
  const currency =
    typeof session.currency === "string" && session.currency.trim()
      ? session.currency.trim().toLowerCase()
      : "usd";

  const outcome = await db.transaction(async (tx) => {
    const [existingUser] = await tx
      .select({
        id: users.id,
        stripeCustomerId: users.stripeCustomerId,
      })
      .from(users)
      .where(eq(users.id, userId))
      .for("update")
      .limit(1);

    if (!existingUser) {
      return {
        fulfilled: false,
        isNewlyFulfilled: false,
        plan: "free" as Plan,
        isDonor: false,
        totalDonatedCents: 0,
      };
    }

    const insertedRows = await tx
      .insert(payments)
      .values({
        id: crypto.randomUUID(),
        userId,
        stripeSessionId: session.id,
        stripePaymentIntentId: paymentIntentId,
        kind,
        amountCents,
        currency,
        status: "completed",
        createdAt: now,
      })
      .onConflictDoNothing({ target: payments.stripeSessionId })
      .returning({ id: payments.id });

    if (customerId && !existingUser.stripeCustomerId) {
      await tx
        .update(users)
        .set({ stripeCustomerId: customerId, updatedAt: now })
        .where(eq(users.id, userId));
    }

    const summary = await recomputeUserEntitlements(tx, userId, now, {
      preserveExistingPro: true,
    });
    return {
      fulfilled: true,
      isNewlyFulfilled: insertedRows.length > 0,
      ...summary,
    };
  });

  if (outcome.fulfilled && outcome.isNewlyFulfilled) {
    await trackServerPaymentCompleted({
      userId,
      kind,
      amountCents,
      currency,
      plan: outcome.plan,
      request,
    });
  }

  return {
    fulfilled: outcome.fulfilled,
    plan: outcome.plan,
    isDonor: outcome.isDonor,
    totalDonatedCents: outcome.totalDonatedCents,
  };
}

/**
 * Handles a `charge.refunded` Stripe event by marking the matching payment as
 * refunded and recomputing the user's remaining entitlements.
 */
export async function handleChargeRefunded(
  db: AppDatabase,
  charge: StripeChargeLike,
  now: Date = new Date(),
): Promise<boolean> {
  const paymentIntentId = extractStripeId(charge.payment_intent);
  if (!paymentIntentId) {
    return false;
  }

  const isFullyRefunded =
    charge.refunded === true ||
    (typeof charge.amount === "number" &&
      typeof charge.amount_refunded === "number" &&
      charge.amount > 0 &&
      charge.amount_refunded >= charge.amount);

  if (!isFullyRefunded) {
    return false;
  }

  const refundOutcome = await db.transaction(async (tx) => {
    const [paymentRow] = await tx
      .select({
        id: payments.id,
        userId: payments.userId,
        status: payments.status,
      })
      .from(payments)
      .where(eq(payments.stripePaymentIntentId, paymentIntentId))
      .limit(1);

    if (!paymentRow) {
      return null;
    }

    const isNewlyRefunded = paymentRow.status !== "refunded";
    if (isNewlyRefunded) {
      await tx
        .update(payments)
        .set({ status: "refunded", refundedAt: now })
        .where(eq(payments.id, paymentRow.id));
    }

    const summary = await recomputeUserEntitlements(tx, paymentRow.userId, now, {
      preserveExistingPro: false,
    });
    return {
      userId: paymentRow.userId,
      isNewlyRefunded,
      plan: summary.plan,
    };
  });

  if (!refundOutcome) {
    return false;
  }

  if (refundOutcome.isNewlyRefunded) {
    await trackServerPaymentRefunded({
      userId: refundOutcome.userId,
      plan: refundOutcome.plan,
    });
  }

  return true;
}

/**
 * Creates a Stripe Hosted Checkout session for either the $5 Supporter Pack or
 * a custom voluntary tip amount.
 */
export async function handleBillingCheckout(
  rawBody: unknown,
  deps: BillingServiceDeps,
): Promise<BillingCheckoutServiceResult> {
  if (!deps.session) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }

  const parsed = BillingCheckoutRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return { status: 400, body: { error: "INVALID_REQUEST" } };
  }

  if (!deps.db || !deps.stripe) {
    return { status: 503, body: { error: "BILLING_NOT_CONFIGURED" } };
  }

  const [userRow] = await deps.db
    .select({
      id: users.id,
      email: users.email,
      plan: users.plan,
      stripeCustomerId: users.stripeCustomerId,
    })
    .from(users)
    .where(eq(users.id, deps.session.id))
    .limit(1);

  if (!userRow) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }

  const payload = parsed.data;
  if (payload.kind === "supporter_pack" && userRow.plan === "pro") {
    return { status: 409, body: { error: "ALREADY_SUPPORTER" } };
  }

  const amountCents =
    payload.kind === "supporter_pack"
      ? SUPPORTER_PACK_PRICE_CENTS
      : payload.amountCents;

  const productName =
    payload.kind === "supporter_pack"
      ? "QuackType Supporter Pack"
      : `QuackType Creator Tip (${formatUsdLabel(amountCents)})`;

  const productDescription =
    payload.kind === "supporter_pack"
      ? "One-time unlock for Custom Themes, Modular Layouts, Supporter Duck Cosmetics, Sound Packs, and Supporter Badge."
      : amountCents >= SUPPORTER_PACK_PRICE_CENTS
        ? "Voluntary tip supporting QuackType development — includes Donor Badge & full Supporter Pack perks."
        : "Voluntary tip supporting QuackType development — includes the Donor Badge.";

  const origin = deps.origin?.replace(/\/+$/, "") || "http://localhost:3000";

  try {
    const checkoutSession = await deps.stripe.checkout.sessions.create({
      mode: "payment",
      submit_type: "pay",
      ...(userRow.stripeCustomerId
        ? { customer: userRow.stripeCustomerId }
        : { customer_email: userRow.email }),
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: amountCents,
            product_data: {
              name: productName,
              description: productDescription,
            },
          },
        },
      ],
      metadata: {
        userId: userRow.id,
        kind: payload.kind,
      },
      payment_intent_data: {
        metadata: {
          userId: userRow.id,
          kind: payload.kind,
        },
      },
      success_url: `${origin}/support?status=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/support?status=cancelled`,
    });

    if (!checkoutSession.url) {
      return { status: 502, body: { error: "STRIPE_SESSION_URL_MISSING" } };
    }

    return {
      status: 200,
      body: { checkoutUrl: checkoutSession.url },
    };
  } catch {
    return { status: 502, body: { error: "STRIPE_CHECKOUT_FAILED" } };
  }
}

/**
 * Verifies a Stripe webhook signature and processes checkout completion and
 * refund events idempotently.
 */
export async function handleBillingWebhook(
  rawBody: string,
  signatureHeader: string | null,
  deps: BillingServiceDeps,
): Promise<BillingWebhookServiceResult> {
  if (!deps.db || !deps.stripe || !deps.webhookSecret) {
    return { status: 503, body: { error: "BILLING_NOT_CONFIGURED" } };
  }

  if (!signatureHeader || !signatureHeader.trim()) {
    return { status: 400, body: { error: "MISSING_SIGNATURE" } };
  }

  let event: StripeEventLike;
  try {
    event = deps.stripe.webhooks.constructEvent(
      rawBody,
      signatureHeader,
      deps.webhookSecret,
    );
  } catch {
    return { status: 400, body: { error: "INVALID_SIGNATURE" } };
  }

  const now = deps.now ?? new Date();
  if (event.type === "checkout.session.completed") {
    await fulfillCompletedCheckoutSession(
      deps.db,
      event.data.object as StripeCheckoutSessionLike,
      now,
    );
  } else if (event.type === "charge.refunded") {
    await handleChargeRefunded(deps.db, event.data.object as StripeChargeLike, now);
  }

  return { status: 200, body: { received: true } };
}

/**
 * Verifies a returning Stripe Checkout Session for the authenticated user and
 * idempotently fulfills entitlements immediately without waiting on webhook lag.
 */
export async function handleBillingConfirm(
  sessionId: string | null | undefined,
  deps: BillingServiceDeps,
): Promise<BillingConfirmServiceResult> {
  if (!deps.session) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }

  const trimmedId = sessionId?.trim();
  if (!trimmedId || !trimmedId.startsWith("cs_") || trimmedId.length > 200) {
    return { status: 400, body: { error: "INVALID_SESSION_ID" } };
  }

  if (!deps.db || !deps.stripe) {
    return { status: 503, body: { error: "BILLING_NOT_CONFIGURED" } };
  }

  let checkoutSession: StripeCheckoutSessionLike;
  try {
    checkoutSession = await deps.stripe.checkout.sessions.retrieve(trimmedId);
  } catch {
    return { status: 502, body: { error: "STRIPE_RETRIEVE_FAILED" } };
  }

  if (checkoutSession.metadata?.userId !== deps.session.id) {
    return { status: 403, body: { error: "FORBIDDEN" } };
  }

  const now = deps.now ?? new Date();
  if (checkoutSession.payment_status === "paid") {
    const result = await fulfillCompletedCheckoutSession(
      deps.db,
      checkoutSession,
      now,
      deps.request,
    );
    return {
      status: 200,
      body: {
        status: "completed",
        plan: result.plan,
        isDonor: result.isDonor,
        totalDonatedCents: result.totalDonatedCents,
      },
    };
  }

  const [userRow] = await deps.db
    .select({
      plan: users.plan,
      donatedAt: users.donatedAt,
      totalDonatedCents: users.totalDonatedCents,
    })
    .from(users)
    .where(eq(users.id, deps.session.id))
    .limit(1);

  return {
    status: 200,
    body: {
      status: "pending",
      plan: userRow?.plan === "pro" ? "pro" : "free",
      isDonor: Boolean(userRow?.donatedAt),
      totalDonatedCents: userRow?.totalDonatedCents ?? 0,
    },
  };
}
