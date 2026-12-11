import { analytics } from "@heycatch/sdk";
import type { Plan } from "@typing-game/shared";

const projectKey =
  process.env.HEYCATCH_PROJECT_KEY?.trim() ||
  process.env.NEXT_PUBLIC_HEYCATCH_PROJECT_KEY?.trim() ||
  "";

if (projectKey) {
  analytics.init({
    projectKey,
  });
}

function isTestEnvironment(): boolean {
  return process.env.NODE_ENV === "test";
}

export interface ServerSignupEventParams {
  userId: string;
  email: string;
  name: string;
  plan: Plan;
  createdAt?: string;
  request?: Request;
}

export interface ServerPaymentEventParams {
  userId: string;
  kind: "supporter_pack" | "tip";
  amountCents: number;
  currency: string;
  plan: Plan;
  request?: Request;
}

export interface ServerRefundEventParams {
  userId: string;
  plan: Plan;
}

export async function trackServerSignupCompleted(
  params: ServerSignupEventParams,
): Promise<void> {
  if (!projectKey || isTestEnvironment()) {
    return;
  }

  try {
    await analytics.setIdentity(
      params.userId,
      {
        email: params.email,
        name: params.name,
        plan: params.plan,
      },
      params.createdAt ? { signup_date: params.createdAt } : undefined,
    );
    await analytics.trackEvent(
      "signup_completed",
      { plan: params.plan },
      params.request
        ? { userId: params.userId, request: params.request }
        : { userId: params.userId },
    );
  } catch {
    // Analytics errors must never interrupt auth flows.
  }
}

export async function trackServerPaymentCompleted(
  params: ServerPaymentEventParams,
): Promise<void> {
  if (!projectKey || isTestEnvironment()) {
    return;
  }

  try {
    await analytics.setIdentity(params.userId, { plan: params.plan });
    await analytics.trackEvent(
      "payment_completed",
      {
        kind: params.kind,
        amount_cents: params.amountCents,
        currency: params.currency,
        plan: params.plan,
      },
      params.request
        ? { userId: params.userId, request: params.request }
        : { userId: params.userId },
    );
  } catch {
    // Analytics errors must never interrupt billing fulfillment.
  }
}

export async function trackServerPaymentRefunded(
  params: ServerRefundEventParams,
): Promise<void> {
  if (!projectKey || isTestEnvironment()) {
    return;
  }

  try {
    await analytics.setIdentity(params.userId, { plan: params.plan });
    await analytics.trackEvent(
      "payment_refunded",
      { plan: params.plan },
      { userId: params.userId },
    );
  } catch {
    // Analytics errors must never interrupt refund processing.
  }
}
