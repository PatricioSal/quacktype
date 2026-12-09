# Supporter Pack, Tips & Customization — Design Spec

> **Status:** Approved  
> **Date:** 2026-12-09  
> **Branch:** `feat/supporter-pack-stripe`

---

## 1. Intent & Why

Keep QuackType **100% free to play** with zero pay-to-win mechanics, while giving players a clean way to support development via a **\$5 one-time Supporter Pack** or a **voluntary tip of any amount**. Supporters unlock cosmetic and personalization perks; all skill unlocks (like 150-WPM `Cyber Duck`) remain earned only.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Stripe Checkout + Verified Webhooks + Idempotent `payments` ledger** in Neon Postgres for one-time Supporter Pack (\$5) and voluntary tips (\$1–\$500).
- **Automatic threshold upgrade:** Any tip grants the **Donor** badge; buying the Supporter Pack *or* reaching **\$5+ cumulative tips** unlocks full **Supporter** (`plan = "pro"`) access permanently.
- **Dedicated `/support` page** + subtle contextual links on locked Settings controls, degrading gracefully when `STRIPE_SECRET_KEY` isn't configured (e.g., static previews).
- **Supporter Perks:**
  1. **Modular Layout Customizer** *(already gated behind `hasProAccess`)*
  2. **Custom Page Theme Builder** — 6 core color pickers (Background, Surface, Text, Accent, Caret, Error) + auto-derived secondary tokens + optional Advanced 10-token drawer, live contrast readability warning, "Start from built-in preset", and Reset.
  3. **Supporter & Donor Badges** — distinct **Supporter** (gold star/quill) and **Donor** (heart) badges shown on Profile, Global Leaderboard, Multiplayer Lobby, Race Track, and Post-Race Podium, with a Settings preference (`Auto` / `Supporter` / `Donor` / `Hidden`).
  4. **Supporter Cosmetics:**
     - Hat: **Golden Top Hat** (obsidian silk top hat + gold band)
     - Race Trail: **Gold Stardust** (sparkling gold trail) — *plus* live trail rendering on `RaceTrack.tsx` for all 3 existing free trails (`Minimal Line`, `Subtle Ripple`, `Sparks`)
     - Duck Finishes: **Royal Obsidian-Gold** + **Iridescent Holo**
     - Duck Portrait Frames: **Supporter Gold** + **Supporter Holo** around framed `DuckAvatar.tsx`
  5. **Keystroke Sound Packs** (Web Audio API in `sound.ts`): *Thocky Linear*, *Creamy Tactile*, *Vintage Typewriter*, and *Lo-Fi Soft* (alongside free *Classic Mechanical*).
  6. **Podium & New-PB Confetti Burst** — lightweight, zero-dependency celebration burst on top-3 multiplayer finishes (`MultiplayerPodium.tsx`) and Solo new Personal Bests (`MatchResults.tsx`), disabled under `prefers-reduced-motion`.
- **Free Secret Easter Egg — "Quack" Keystroke Sound:**
  - Clicking **Test sound** in Settings **15 times** permanently unlocks the **Quack** sound pack for *everyone* (free or paid), saved in `localStorage` for guests and synced to Postgres for signed-in users. Each keystroke plays a subtly pitch-varied quack; typos play a lower honk.

### Non-Goals (Deferred)
- Recurring subscriptions, Stripe Customer Portal, shareable theme import codes, private room custom titles, match history CSV export, or an `/admin` billing dashboard.

### Anti-Goals
- Clients can **never** self-assign `plan`, `role`, `donatedAt`, `totalDonatedCents`, or spoof Supporter badges/cosmetics in `/api/preferences` or multiplayer WebSockets.
- Paying never unlocks `Cyber Duck` or alters WPM/accuracy/matchmaking.

---

## 3. Approaches Considered

1. **Stripe Checkout + Verified Webhooks + Idempotent `payments` Table *(Chosen)*** — Server creates Hosted Checkout Sessions using dynamic `price_data` (no manual Stripe catalog required), fulfills idempotently via `POST /api/billing/webhook` (plus a fallback confirmation check on `/support?status=success` so the UI never races the webhook), and cleanly recomputes entitlements on refunds.
2. **Polar / Lemon Squeezy (Merchant of Record)** — Handles global VAT/sales tax automatically, but higher fees and extra product-catalog setup. Deferred.
3. **Perks-Only with Deferred Billing** — Delays self-serve support. Superseded by #1 since #1 also degrades gracefully when Stripe keys are absent.

---

## 4. Architecture & Data Model

### Database (Drizzle migration `0005_*.sql`)
- **`users` additions:**
  - `donatedAt: timestamp("donated_at", { withTimezone: true })` (nullable)
  - `totalDonatedCents: integer("total_donated_cents").notNull().default(0)`
  - `stripeCustomerId: text("stripe_customer_id").unique()` (nullable)
- **New `payments` table:**
  - `id` (PK), `userId` (FK → `users.id` cascade), `stripeSessionId` (unique), `stripePaymentIntentId` (unique, nullable), `kind` (`"supporter_pack" | "tip"`), `amountCents`, `currency` (`"usd"`), `status` (`"completed" | "refunded"`), `createdAt`, `refundedAt`.
- **Entitlement recomputation rule** (runs transactionally on both `checkout.session.completed` and `charge.refunded`):
  - `totalDonatedCents` = sum of `amountCents` across all `completed` rows for `userId`
  - `donatedAt` = earliest `createdAt` of a `completed` row (or `null` if none)
  - `plan` = `"pro"` if any `completed` row has `kind === "supporter_pack"` **or** `totalDonatedCents >= 500`, else `"free"` (never downgrades manually-promoted admins since `hasProAccess` checks `plan === "pro" || role === "admin"`).

### Billing API Routes (`apps/web/src/app/api/billing/...`)
- `POST /api/billing/checkout` — Authenticated, same-origin, rate-limited (`10/min`). Accepts `{ kind: "supporter_pack" }` (\$5 fixed server-side; returns `409` if already `plan === "pro"`) or `{ kind: "tip", amountCents }` (`100`–`50000`). Returns `{ checkoutUrl }`.
- `POST /api/billing/webhook` — Verifies `stripe-signature` against raw request body using `STRIPE_WEBHOOK_SECRET`. Handles `checkout.session.completed` (when `payment_status === "paid"`) and `charge.refunded`.
- `GET /api/billing/confirm?session_id=...` — Authenticated; verifies that the Stripe Checkout Session belongs to the signed-in user and calls the same idempotent fulfillment helper as the webhook so `/support?status=success` reflects unlocked perks immediately.

### Shared Schemas & Server-Authoritative Enforcement
- **`packages/shared/src/schemas/settings.ts`:**
  - Extend `ThemeIdSchema` with `"custom"`, add `CustomThemePaletteSchema` + deterministic token derivation helper (`deriveCustomThemeTokens`).
  - Extend `DuckFinishSchema` (`royal-obsidian`, `iridescent-holo`), `DuckAccessorySchema` (`golden-top-hat`), `DuckTrailSchema` (`gold-stardust`), add `DuckFrameSchema` (`default`, `supporter-gold`, `supporter-holo`), `SoundPackSchema` (`classic`, `thocky`, `tactile`, `typewriter`, `lofi`, `quack`), `BadgeDisplayPreferenceSchema` (`auto`, `supporter`, `donor`, `hidden`), and `quackUnlocked?: boolean`.
  - Add pure entitlement helpers (`isSupporter*`, `hasUnauthorizedSupporterVisuals`, `sanitizeDuckForEntitlement`, `sanitizeVisualSettingsForEntitlement`, `resolveDisplayedBadge`) used identically on server, realtime DO, and client.
- **`preferences-service.ts`:** Enforce `hasProAccess` on `PUT` (`403 PRO_REQUIRED` on unauthorized custom layout/theme/cosmetic/sound pack) and sanitize on `GET`. Always allow `quackUnlocked` and `soundPack: "quack"` when unlocked.
- **`realtime-token-service.ts` & `apps/realtime/src/room-do.ts`:** Embed server-verified `badge` in the short-lived realtime JWT; `room-do.ts` strips unauthorized supporter duck finishes/hats/trails/frames on `hello` and broadcasts verified `badge` on `RoomPlayerState`.
- **`db/settlement.ts` & `leaderboard-service.ts`:** Include resolved `badge` on `LeaderboardEntryDto` and donor/supporter summary on `ProfileResponse`.

---

## 5. Key Calls & Verification
- **Sign-in required to check out:** Guests clicking Buy/Tip on `/support` are prompted to sign in first so Stripe payments always bind cleanly to a real account.
- **Nav placement:** Add a subtle **Support** link in `AppNav.tsx` and `AppFooter.tsx`.
- **No external confetti library:** Pure lightweight CSS/SVG animation in `ConfettiBurst.tsx`.
- **Verification:** `corepack pnpm typecheck`, `corepack pnpm test`, and `corepack pnpm build` must all pass cleanly.
