"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  BillingCheckoutResponseSchema,
  BillingConfirmResponseSchema,
  MAX_TIP_CENTS,
  MIN_TIP_CENTS,
  SUPPORTER_PACK_PRICE_CENTS,
  type BillingCheckoutRequest,
} from "@typing-game/shared";
import { useAuthSession } from "@/lib/auth-client";
import { startSocialSignIn, type SocialSignInProvider } from "@/lib/sign-in";
import { ConfettiBurst } from "./ConfettiBurst";
import { DuckAvatar } from "./DuckAvatar";
import { EmailAuthForm } from "./EmailAuthForm";
import { PlayerBadge } from "./PlayerBadge";
import { usePreferences } from "./PreferencesProvider";

export interface SupportViewProps {
  billingEnabled: boolean;
  initialStatus?: string | null;
  initialSessionId?: string | null;
}

const TIP_PRESETS = [
  { cents: 200, label: "$2" },
  { cents: 500, label: "$5" },
  { cents: 1000, label: "$10" },
] as const;

const SUPPORTER_PERKS = [
  "Modular Layout Customizer (5 arena layout controls)",
  "Custom Page Theme Builder (design your own color palette)",
  "Supporter Badge on Leaderboard, Lobby, Race Track & Podium",
  "Golden Top Hat, Gold Stardust Trail, Royal Obsidian & Holo Duck + Frames",
  "4 Keystroke Sound Packs (Thocky, Tactile, Typewriter, Lo-Fi)",
  "Celebration Confetti on New Personal Bests & Top-3 Podiums",
] as const;

export function SupportView({
  billingEnabled,
  initialStatus = null,
  initialSessionId = null,
}: SupportViewProps) {
  const { user, isPending: isSessionPending } = useAuthSession();
  const { plan, isDonor, totalDonatedCents, refreshEntitlements } =
    usePreferences();

  const [selectedTipCents, setSelectedTipCents] = useState<number>(500);
  const [customTipDollars, setCustomTipDollars] = useState<string>("");
  const [isSubmittingKind, setIsSubmittingKind] = useState<
    "supporter_pack" | "tip" | null
  >(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [showSignInBox, setShowSignInBox] = useState<boolean>(false);
  const [confirmState, setConfirmState] = useState<
    "idle" | "confirming" | "completed" | "pending" | "error"
  >("idle");

  const isSupporter = plan === "pro";

  useEffect(() => {
    if (
      initialStatus !== "success" ||
      !initialSessionId ||
      isSessionPending ||
      !user
    ) {
      return;
    }

    let cancelled = false;
    setConfirmState("confirming");

    void (async () => {
      try {
        const res = await fetch("/api/billing/confirm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId: initialSessionId }),
        });
        if (cancelled) return;
        if (!res.ok) {
          setConfirmState("error");
          return;
        }
        const json: unknown = await res.json();
        const parsed = BillingConfirmResponseSchema.safeParse(json);
        if (!parsed.success || cancelled) {
          setConfirmState("error");
          return;
        }
        await refreshEntitlements();
        if (!cancelled) {
          setConfirmState(
            parsed.data.status === "completed" ? "completed" : "pending",
          );
        }
      } catch {
        if (!cancelled) {
          setConfirmState("error");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [initialStatus, initialSessionId, isSessionPending, user, refreshEntitlements]);

  async function startCheckout(payload: BillingCheckoutRequest) {
    if (!user) {
      setShowSignInBox(true);
      setCheckoutError("Sign in first so your perks attach to your account.");
      return;
    }
    if (!billingEnabled) {
      setCheckoutError(
        "Stripe checkout is not configured in this environment.",
      );
      return;
    }

    setCheckoutError(null);
    setIsSubmittingKind(payload.kind);

    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json: unknown = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errCode =
          typeof (json as { error?: unknown }).error === "string"
            ? (json as { error: string }).error
            : null;
        if (errCode === "ALREADY_SUPPORTER") {
          setCheckoutError(
            "You already have the Supporter Pack unlocked! You can still send a creator tip below.",
          );
        } else if (errCode === "BILLING_NOT_CONFIGURED") {
          setCheckoutError(
            "Stripe checkout is not configured in this environment.",
          );
        } else {
          setCheckoutError(
            "Unable to start checkout right now. Please try again.",
          );
        }
        setIsSubmittingKind(null);
        return;
      }

      const parsed = BillingCheckoutResponseSchema.safeParse(json);
      if (!parsed.success) {
        setCheckoutError("Invalid checkout response received.");
        setIsSubmittingKind(null);
        return;
      }

      window.location.assign(parsed.data.checkoutUrl);
    } catch {
      setCheckoutError("Network error while starting checkout.");
      setIsSubmittingKind(null);
    }
  }

  function handleTipSubmit() {
    let cents = selectedTipCents;
    if (customTipDollars.trim()) {
      const parsedDollars = Number.parseFloat(customTipDollars.trim());
      if (!Number.isFinite(parsedDollars)) {
        setCheckoutError("Enter a valid dollar amount between $1 and $500.");
        return;
      }
      cents = Math.round(parsedDollars * 100);
    }

    if (cents < MIN_TIP_CENTS || cents > MAX_TIP_CENTS) {
      setCheckoutError("Tips must be between $1 and $500.");
      return;
    }

    void startCheckout({ kind: "tip", amountCents: cents });
  }

  async function handleSocialSignIn(provider: SocialSignInProvider) {
    setSignInError(null);
    const err = await startSocialSignIn(provider);
    if (err) {
      setSignInError(err);
    }
  }

  const effectiveTipCents = customTipDollars.trim()
    ? Math.round((Number.parseFloat(customTipDollars.trim()) || 0) * 100)
    : selectedTipCents;

  return (
    <div className="flex flex-col gap-6">
      {/* Return Status Banners */}
      {initialStatus === "success" ? (
        <div
          role="status"
          data-testid="support-success-banner"
          className="relative flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-400/50 bg-amber-400/10 px-5 py-4"
        >
          <ConfettiBurst active={confirmState === "completed" || isSupporter} />
          <div className="space-y-1">
            <h2 className="text-base font-bold text-[var(--text)]">
              Thank you for supporting QuackType!
            </h2>
            <p className="text-xs text-[var(--muted)]">
              {confirmState === "confirming"
                ? "Confirming your payment and unlocking perks…"
                : confirmState === "pending"
                  ? "Your payment is still processing — perks will unlock automatically once confirmed."
                  : "Your badge and supporter perks are ready in Settings."}
            </p>
          </div>
          <Link
            href="/settings"
            className="inline-flex items-center rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90"
          >
            Customize in Settings →
          </Link>
        </div>
      ) : null}

      {initialStatus === "cancelled" ? (
        <div
          role="status"
          data-testid="support-cancelled-banner"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-3.5 text-xs text-[var(--muted)]"
        >
          Checkout was cancelled — no charge was made.
        </div>
      ) : null}

      {!billingEnabled ? (
        <div
          role="note"
          data-testid="billing-unconfigured-notice"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface-alt)]/50 px-5 py-3.5 text-xs text-[var(--muted)]"
        >
          Stripe checkout is disabled in this environment (no{" "}
          <code>STRIPE_SECRET_KEY</code> configured). Previewing perks only.
        </div>
      ) : null}

      {checkoutError ? (
        <div
          role="alert"
          className="rounded-xl border border-[var(--error)]/40 bg-[var(--error)]/10 px-4 py-3 text-xs font-medium text-[var(--error)]"
        >
          {checkoutError}
        </div>
      ) : null}

      {/* Current Account Supporter Status */}
      {user ? (
        <section
          aria-label="Your support status"
          className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-4"
        >
          <div className="flex items-center gap-3">
            <DuckAvatar
              duck={{
                finish: isSupporter ? "royal-obsidian" : "mallard-teal",
                accessory: isSupporter ? "golden-top-hat" : "shades",
                trail: isSupporter ? "gold-stardust" : "minimal-line",
                frame: isSupporter ? "supporter-gold" : "default",
              }}
              size={44}
              framed
            />
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-[var(--text)]">
                  {user.displayName}
                </span>
                {isSupporter ? <PlayerBadge badge="supporter" variant="pill" /> : null}
                {isDonor ? <PlayerBadge badge="donor" variant="pill" /> : null}
              </div>
              <p className="text-xs text-[var(--muted)]">
                {isSupporter
                  ? "Supporter Pack unlocked forever — thank you!"
                  : isDonor
                    ? `Donor badge active ($${(totalDonatedCents / 100).toFixed(2)} tipped · reach $5.00 total to unlock Supporter Pack)`
                    : "Free account — all core game modes & Cyber Duck (150 WPM) are 100% free."}
              </p>
            </div>
          </div>
          {isSupporter ? (
            <Link
              href="/settings"
              className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2 text-xs font-medium text-[var(--text)] hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
            >
              Open Settings →
            </Link>
          ) : null}
        </section>
      ) : null}

      {/* Two Main Cards: Supporter Pack ($5) & Leave a Tip */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Card 1: Supporter Pack */}
        <section
          aria-labelledby="supporter-pack-heading"
          className="flex flex-col justify-between gap-6 rounded-xl border border-amber-400/40 bg-[var(--surface)] p-6"
        >
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-2">
                  <h2
                    id="supporter-pack-heading"
                    className="text-lg font-bold tracking-tight text-[var(--text)]"
                  >
                    Supporter Pack
                  </h2>
                  <PlayerBadge badge="supporter" variant="pill" />
                </div>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  One-time payment — yours forever. Zero pay-to-win.
                </p>
              </div>
              <div className="text-right">
                <div className="text-2xl font-bold tabular-nums text-[var(--accent)]">
                  ${SUPPORTER_PACK_PRICE_CENTS / 100}
                </div>
                <div className="text-[11px] text-[var(--muted)]">once</div>
              </div>
            </div>

            <div className="flex items-center justify-center gap-6 rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 py-4">
              <DuckAvatar
                duck={{
                  finish: "royal-obsidian",
                  accessory: "golden-top-hat",
                  trail: "gold-stardust",
                  frame: "supporter-gold",
                }}
                size={68}
                framed
                label="Royal Obsidian duck with Golden Top Hat and Gold Frame"
              />
              <DuckAvatar
                duck={{
                  finish: "iridescent-holo",
                  accessory: "crown",
                  trail: "gold-stardust",
                  frame: "supporter-holo",
                }}
                size={68}
                framed
                label="Iridescent Holo duck with Holo Frame"
              />
            </div>

            <ul className="space-y-2 text-xs text-[var(--text)]">
              {SUPPORTER_PERKS.map((perk) => (
                <li key={perk} className="flex items-start gap-2">
                  <span aria-hidden="true" className="text-amber-300">
                    ✓
                  </span>
                  <span>{perk}</span>
                </li>
              ))}
            </ul>
          </div>

          {isSupporter ? (
            <div className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-4 py-2.5 text-center text-xs font-semibold text-amber-300">
              Unlocked — Thank you for supporting QuackType!
            </div>
          ) : (
            <button
              type="button"
              disabled={!billingEnabled || isSubmittingKind !== null}
              onClick={() => void startCheckout({ kind: "supporter_pack" })}
              className="inline-flex w-full items-center justify-center rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              {isSubmittingKind === "supporter_pack"
                ? "Redirecting to Stripe…"
                : user
                  ? "Unlock Supporter Pack — $5"
                  : "Sign in to Unlock — $5"}
            </button>
          )}
        </section>

        {/* Card 2: Voluntary Tip */}
        <section
          aria-labelledby="leave-tip-heading"
          className="flex flex-col justify-between gap-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6"
        >
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-2">
                  <h2
                    id="leave-tip-heading"
                    className="text-lg font-bold tracking-tight text-[var(--text)]"
                  >
                    Leave a Tip
                  </h2>
                  <PlayerBadge badge="donor" variant="pill" />
                </div>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  Want to support QuackType just because? Every tip helps keep
                  servers fast and ad-free.
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <span className="text-xs font-medium text-[var(--text)]">
                Choose an amount
              </span>
              <div className="grid grid-cols-3 gap-2">
                {TIP_PRESETS.map((preset) => {
                  const isSelected =
                    !customTipDollars.trim() &&
                    selectedTipCents === preset.cents;
                  return (
                    <button
                      key={preset.cents}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => {
                        setCustomTipDollars("");
                        setSelectedTipCents(preset.cents);
                      }}
                      className={`rounded-lg border px-3 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        isSelected
                          ? "border-[var(--accent)] bg-[var(--surface-alt)] text-[var(--accent)]"
                          : "border-[var(--border)] bg-[var(--bg)]/60 text-[var(--text)] hover:border-[var(--accent)]/50"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="custom-tip-dollars"
                className="block text-xs font-medium text-[var(--muted)]"
              >
                Or custom amount (USD, $1 – $500)
              </label>
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[var(--muted)]"
                >
                  $
                </span>
                <input
                  id="custom-tip-dollars"
                  type="number"
                  min={1}
                  max={500}
                  step="0.50"
                  placeholder="e.g. 7"
                  value={customTipDollars}
                  onChange={(event) => setCustomTipDollars(event.target.value)}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] py-2 pl-7 pr-3 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                />
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/45 p-3.5 text-xs leading-relaxed text-[var(--muted)]">
              <p>
                <strong className="text-[var(--text)]">
                  Donor Badge included on any tip.
                </strong>{" "}
                Tipping <strong>$5 or more</strong> (in one tip or across
                multiple tips) automatically unlocks the full{" "}
                <strong className="text-[var(--text)]">Supporter Pack</strong>{" "}
                too!
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!billingEnabled || isSubmittingKind !== null}
            onClick={handleTipSubmit}
            className="inline-flex w-full items-center justify-center rounded-lg border border-[var(--accent)]/60 bg-[var(--surface-alt)] px-4 py-2.5 text-sm font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--bg)] disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            {isSubmittingKind === "tip"
              ? "Redirecting to Stripe…"
              : user
                ? `Send $${((effectiveTipCents || 500) / 100).toFixed(
                    (effectiveTipCents || 500) % 100 === 0 ? 0 : 2,
                  )} Tip`
                : "Sign in to Send Tip"}
          </button>
        </section>
      </div>

      {/* Inline Guest Sign-in Box when guest clicks checkout */}
      {!user && showSignInBox ? (
        <section
          aria-label="Sign in to support QuackType"
          className="mx-auto w-full max-w-xl space-y-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6"
        >
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-[var(--text)]">
              Sign in to link your supporter perks
            </h3>
            <p className="text-xs text-[var(--muted)]">
              Sign in so your badge, custom themes, and cosmetics stay saved to
              your account forever.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => void handleSocialSignIn("github")}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--text)] hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
            >
              Continue with GitHub
            </button>
            <button
              type="button"
              onClick={() => void handleSocialSignIn("google")}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--text)] hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
            >
              Continue with Google
            </button>
          </div>

          {signInError ? (
            <p role="alert" className="text-xs text-[var(--error)]">
              {signInError}
            </p>
          ) : null}

          <div className="border-t border-[var(--border)] pt-4">
            <EmailAuthForm />
          </div>
        </section>
      ) : null}
    </div>
  );
}
