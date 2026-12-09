// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppDatabase } from "@/db";
import { payments, schema, users } from "@/db/schema";
import {
  handleBillingCheckout,
  handleBillingConfirm,
  handleBillingWebhook,
  resolveBillingOrigin,
  type BillingStripeClient,
  type StripeCheckoutSessionLike,
  type StripeEventLike,
} from "../billing-service";

const DRIZZLE_DIR = path.resolve(import.meta.dirname, "../../../drizzle");

async function applyGeneratedMigrations(client: PGlite): Promise<void> {
  const sqlFiles = readdirSync(DRIZZLE_DIR)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  for (const file of sqlFiles) {
    const migrationSql = readFileSync(path.join(DRIZZLE_DIR, file), "utf8");
    const statements = migrationSql
      .split("--> statement-breakpoint")
      .map((stmt) => stmt.trim())
      .filter((stmt) => stmt.length > 0);
    for (const statement of statements) {
      await client.exec(statement);
    }
  }
}

describe("Stripe billing service (PGlite real Postgres)", () => {
  let client: PGlite;
  let db: AppDatabase;

  beforeEach(async () => {
    client = new PGlite();
    await applyGeneratedMigrations(client);
    db = drizzle(client, { schema }) as unknown as AppDatabase;

    await db.insert(users).values({
      id: "usr-free",
      name: "Alice",
      email: "alice@example.com",
      displayName: "Alice",
      plan: "free",
      role: "user",
    });
  });

  afterEach(async () => {
    await client.close();
  });

  function createMockStripe(overrides?: {
    createUrl?: string;
    retrieveSession?: StripeCheckoutSessionLike;
    constructEvent?: StripeEventLike;
    throwSignature?: boolean;
  }): {
    stripe: BillingStripeClient;
    createSpy: ReturnType<typeof vi.fn>;
  } {
    const createSpy = vi.fn(async () => ({
      id: "cs_test_123",
      url: overrides?.createUrl ?? "https://checkout.stripe.test/session",
    }));

    const stripe: BillingStripeClient = {
      checkout: {
        sessions: {
          create: createSpy,
          retrieve: vi.fn(async () =>
            overrides?.retrieveSession ?? {
              id: "cs_test_123",
              payment_status: "paid",
              amount_total: 500,
              currency: "usd",
              customer: "cus_123",
              payment_intent: "pi_123",
              metadata: { userId: "usr-free", kind: "supporter_pack" },
            },
          ),
        },
      },
      webhooks: {
        constructEvent: vi.fn(() => {
          if (overrides?.throwSignature) {
            throw new Error("Invalid signature");
          }
          return (
            overrides?.constructEvent ?? {
              id: "evt_1",
              type: "checkout.session.completed",
              data: {
                object: {
                  id: "cs_test_123",
                  payment_status: "paid",
                  amount_total: 500,
                  currency: "usd",
                  customer: "cus_123",
                  payment_intent: "pi_123",
                  metadata: { userId: "usr-free", kind: "supporter_pack" },
                },
              },
            }
          );
        }),
      },
    };

    return { stripe, createSpy };
  }

  it("enforces fixed $5 supporter pack price, blocks duplicate purchase, and validates tip bounds", async () => {
    const { stripe, createSpy } = createMockStripe();
    const session = { id: "usr-free", email: "alice@example.com" };

    const packRes = await handleBillingCheckout(
      { kind: "supporter_pack" },
      { db, stripe, session, origin: "https://quacktype.test" },
    );
    expect(packRes).toEqual({
      status: 200,
      body: { checkoutUrl: "https://checkout.stripe.test/session" },
    });
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "payment",
        line_items: [
          expect.objectContaining({
            price_data: expect.objectContaining({
              currency: "usd",
              unit_amount: 500,
            }),
          }),
        ],
        metadata: { userId: "usr-free", kind: "supporter_pack" },
      }),
    );

    const badTipRes = await handleBillingCheckout(
      { kind: "tip", amountCents: 50 },
      { db, stripe, session, origin: "https://quacktype.test" },
    );
    expect(badTipRes.status).toBe(400);

    const unconfiguredRes = await handleBillingCheckout(
      { kind: "supporter_pack" },
      { db, stripe: null, session, origin: "https://quacktype.test" },
    );
    expect(unconfiguredRes).toEqual({
      status: 503,
      body: { error: "BILLING_NOT_CONFIGURED" },
    });

    await db
      .update(users)
      .set({ plan: "pro" })
      .where(eq(users.id, "usr-free"));

    const alreadyRes = await handleBillingCheckout(
      { kind: "supporter_pack" },
      { db, stripe, session, origin: "https://quacktype.test" },
    );
    expect(alreadyRes).toEqual({
      status: 409,
      body: { error: "ALREADY_SUPPORTER" },
    });
  });

  it("rejects invalid webhook signatures, fulfills supporter pack idempotently, and auto-upgrades at $5 cumulative tips", async () => {
    const badSig = createMockStripe({ throwSignature: true });
    const rejected = await handleBillingWebhook("{}", "t=1,v1=bad", {
      db,
      stripe: badSig.stripe,
      webhookSecret: "whsec_test",
    });
    expect(rejected).toEqual({
      status: 400,
      body: { error: "INVALID_SIGNATURE" },
    });

    // Tip #1: $2 -> Donor only (plan stays free)
    const tip1Stripe = createMockStripe({
      constructEvent: {
        id: "evt_tip1",
        type: "checkout.session.completed",
        data: {
          object: {
            id: "cs_tip_1",
            payment_status: "paid",
            amount_total: 200,
            currency: "usd",
            customer: "cus_alice",
            payment_intent: "pi_tip_1",
            metadata: { userId: "usr-free", kind: "tip" },
          },
        },
      },
    });
    const tip1Res = await handleBillingWebhook("{}", "sig", {
      db,
      stripe: tip1Stripe.stripe,
      webhookSecret: "whsec_test",
      now: new Date("2026-12-09T10:00:00.000Z"),
    });
    expect(tip1Res.status).toBe(200);

    // Duplicate webhook delivery must be idempotent
    await handleBillingWebhook("{}", "sig", {
      db,
      stripe: tip1Stripe.stripe,
      webhookSecret: "whsec_test",
      now: new Date("2026-12-09T10:00:05.000Z"),
    });

    const [afterTip1] = await db
      .select()
      .from(users)
      .where(eq(users.id, "usr-free"));
    expect(afterTip1?.plan).toBe("free");
    expect(afterTip1?.totalDonatedCents).toBe(200);
    expect(afterTip1?.donatedAt).not.toBeNull();
    const paymentRows1 = await db.select().from(payments);
    expect(paymentRows1).toHaveLength(1);

    // Tip #2: $3 -> total $5 -> automatically unlocks plan = "pro"
    const tip2Stripe = createMockStripe({
      constructEvent: {
        id: "evt_tip2",
        type: "checkout.session.completed",
        data: {
          object: {
            id: "cs_tip_2",
            payment_status: "paid",
            amount_total: 300,
            currency: "usd",
            customer: "cus_alice",
            payment_intent: "pi_tip_2",
            metadata: { userId: "usr-free", kind: "tip" },
          },
        },
      },
    });
    await handleBillingWebhook("{}", "sig", {
      db,
      stripe: tip2Stripe.stripe,
      webhookSecret: "whsec_test",
      now: new Date("2026-12-09T11:00:00.000Z"),
    });

    const [afterTip2] = await db
      .select()
      .from(users)
      .where(eq(users.id, "usr-free"));
    expect(afterTip2?.plan).toBe("pro");
    expect(afterTip2?.totalDonatedCents).toBe(500);

    // Refund Tip #1 ($2) -> drops to $3 -> plan reverts to free while keeping Donor badge
    const refund1 = createMockStripe({
      constructEvent: {
        id: "evt_ref1",
        type: "charge.refunded",
        data: {
          object: {
            id: "ch_1",
            amount: 200,
            amount_refunded: 200,
            refunded: true,
            payment_intent: "pi_tip_1",
          },
        },
      },
    });
    await handleBillingWebhook("{}", "sig", {
      db,
      stripe: refund1.stripe,
      webhookSecret: "whsec_test",
      now: new Date("2026-12-09T12:00:00.000Z"),
    });

    const [afterRefund1] = await db
      .select()
      .from(users)
      .where(eq(users.id, "usr-free"));
    expect(afterRefund1?.plan).toBe("free");
    expect(afterRefund1?.totalDonatedCents).toBe(300);
    expect(afterRefund1?.donatedAt).not.toBeNull();

    // Refund Tip #2 ($3) -> $0 -> donatedAt clears to null
    const refund2 = createMockStripe({
      constructEvent: {
        id: "evt_ref2",
        type: "charge.refunded",
        data: {
          object: {
            id: "ch_2",
            amount: 300,
            amount_refunded: 300,
            refunded: true,
            payment_intent: "pi_tip_2",
          },
        },
      },
    });
    await handleBillingWebhook("{}", "sig", {
      db,
      stripe: refund2.stripe,
      webhookSecret: "whsec_test",
      now: new Date("2026-12-09T13:00:00.000Z"),
    });

    const [afterRefund2] = await db
      .select()
      .from(users)
      .where(eq(users.id, "usr-free"));
    expect(afterRefund2?.plan).toBe("free");
    expect(afterRefund2?.totalDonatedCents).toBe(0);
    expect(afterRefund2?.donatedAt).toBeNull();
  });

  it("handleBillingConfirm enforces session ownership and fulfills paid session immediately", async () => {
    const { stripe } = createMockStripe({
      retrieveSession: {
        id: "cs_confirm_1",
        payment_status: "paid",
        amount_total: 500,
        currency: "usd",
        customer: "cus_alice",
        payment_intent: "pi_confirm_1",
        metadata: { userId: "usr-free", kind: "supporter_pack" },
      },
    });

    const wrongUser = await handleBillingConfirm("cs_confirm_1", {
      db,
      stripe,
      session: { id: "usr-someone-else", email: "other@example.com" },
    });
    expect(wrongUser).toEqual({ status: 403, body: { error: "FORBIDDEN" } });

    const ok = await handleBillingConfirm("cs_confirm_1", {
      db,
      stripe,
      session: { id: "usr-free", email: "alice@example.com" },
    });
    expect(ok).toEqual({
      status: 200,
      body: {
        status: "completed",
        plan: "pro",
        isDonor: true,
        totalDonatedCents: 500,
      },
    });
  });

  it("preserves manually gifted Pro plan on sub-$5 tips and enforces submit_type='pay' + trusted origins", async () => {
    await db
      .update(users)
      .set({ plan: "pro" })
      .where(eq(users.id, "usr-free"));

    const { stripe, createSpy } = createMockStripe({
      constructEvent: {
        id: "evt_gifted_pro_tip",
        type: "checkout.session.completed",
        data: {
          object: {
            id: "cs_gifted_tip",
            payment_status: "paid",
            amount_total: 200,
            currency: "usd",
            customer: "cus_gifted",
            payment_intent: "pi_gifted",
            metadata: { userId: "usr-free", kind: "tip" },
          },
        },
      },
    });

    const tipCheckout = await handleBillingCheckout(
      { kind: "tip", amountCents: 200 },
      {
        db,
        stripe,
        session: { id: "usr-free", email: "alice@example.com" },
        origin: "https://quacktype.com",
      },
    );
    expect(tipCheckout.status).toBe(200);
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        submit_type: "pay",
      }),
    );

    await handleBillingWebhook("{}", "sig", {
      db,
      stripe,
      webhookSecret: "whsec_test",
    });

    const [giftedUser] = await db
      .select()
      .from(users)
      .where(eq(users.id, "usr-free"));
    expect(giftedUser?.plan).toBe("pro");
    expect(giftedUser?.totalDonatedCents).toBe(200);

    // resolveBillingOrigin rejects untrusted Origin / request.url when configured origins exist
    const resolved = resolveBillingOrigin(
      new Request("https://evil.example/api/billing/checkout", {
        method: "POST",
        headers: { Origin: "https://evil.example" },
      }),
      { NEXT_PUBLIC_APP_URL: "https://quacktype.com" },
    );
    expect(resolved).toBe("https://quacktype.com");
  });
});
