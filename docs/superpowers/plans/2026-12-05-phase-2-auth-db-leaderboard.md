# Phase 2 — Accounts, Persistence, Global Leaderboard & CI/CD Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade the Phase 1 base website into a full-stack persistent application with Neon PostgreSQL + Drizzle ORM (overflow-proof bounded leaderboard & rolling 25-match history), Better Auth (Google & GitHub OAuth), server-authoritative Single Player score settlement, live `/leaderboard` & `/profile` pages, server-enforced Pro layout entitlements, Playwright E2E tests, and GitHub Actions CI.

**Architecture:** `packages/shared` gains Web Crypto HMAC-SHA256 signing helpers and Zod API contracts shared across Next.js routes and future Phase 3 Cloudflare Workers. `apps/web` connects to Neon PostgreSQL via `@neondatabase/serverless` (`Pool`) + Drizzle ORM (tested locally and in CI against real in-process PostgreSQL via `@electric-sql/pglite`), authenticates users with Better Auth (`toNextJsHandler`), and keeps zero-friction guest play intact while unlocking leaderboard rankings, profile history, and synced preferences for signed-in users.

**Tech Stack:** Node 24 LTS, `corepack pnpm`, Next.js 16 (App Router), Drizzle ORM, `@neondatabase/serverless`, `better-auth`, `@better-auth/drizzle-adapter`, `@electric-sql/pglite` (real-Postgres Vitest integration tests), Playwright, GitHub Actions, Vercel.

**Spec:** `docs/superpowers/specs/2026-12-04-typing-game-design.md`

---

## Global Constraints

- **Windows PowerShell note:** Use `corepack pnpm` and forward slashes in code/imports.
- **Overflow-proof database bounds:**
  - `leaderboard_entries`: composite PK `(user_id, difficulty, mode)` — max **6 rows per user forever** (3 difficulties × 2 modes), indexed on `(difficulty, mode, best_wpm_tenths DESC, achieved_at ASC)`. Upsert executes atomically **only if** `EXCLUDED.best_wpm_tenths > leaderboard_entries.best_wpm_tenths`.
  - `recent_matches`: pruned inside the settlement transaction to keep **at most 25 most recent rows per `user_id`**. Includes `room_type` (`'solo' | 'public' | 'private'`), `is_ranked` (boolean), `flagged` (boolean), `flag_reason` (text nullable), and `telemetry_summary` JSONB (`{ meanIkiMs, stdDevIkiMs, pasteBlockedCount }`).
  - `user_stats`: 1 constant-size lifetime rollup row per `user_id` (`games_played`, `multiplayer_wins`, `total_words_typed`, `avg_wpm_tenths`).
- **Single Player settlement rules:**
  - Signed-in users only (guests continue 100% client-side with zero API calls).
  - Server issues HMAC-SHA256 signed sprint token (`{ sessionId, userId, difficulty, promptSeed, issuedAt }`) via `POST /api/singleplayer/start`.
  - `POST /api/singleplayer/finish` verifies signature, session ownership, replay protection (`sessionId`), and duration bounds (`clientDurationMs <= (now - issuedAt) + 500` and `clientDurationMs >= 500`).
  - `is_ranked = (accuracyBps >= 8500 && !flagged)` where `flagged = (wpmTenths > 2600)`.
  - Always persists to `recent_matches` (pruned to 25) and updates `user_stats`; **only** upserts `leaderboard_entries` when `is_ranked === true`.
- **Entitlement boundary:** `PUT /api/preferences` returns `403 { code: "PRO_REQUIRED" }` if `users.plan !== 'pro'` and payload attempts to save `activeLayout.presetId === 'custom'` or non-empty `customPresets`. Max 5 custom presets even for Pro users.
- **Zero login wall:** Guests still play Solo immediately on `/` and customize local visual settings + Pro Preview Sandbox on `/settings` without signing in.

## Review Focus

1. **Replay or cross-user token theft on `POST /api/singleplayer/finish`** → token binds `userId` (reject `403` on mismatch) and `sessionId` primary key prevents duplicate settlement (`409 ALREADY_SETTLED`, never double-incrementing `games_played`). *(Pinned in Task 4)*
2. **Forged short duration or expired sprint token** → reject `clientDurationMs > (now - issuedAt) + 500`, `clientDurationMs < 500`, or tokens older than 30 minutes (`400`). *(Pinned in Task 4)*
3. **Free user bypassing UI to save custom Pro layout directly via `PUT /api/preferences`** → server rejects with `403 { code: "PRO_REQUIRED" }` without mutating Postgres. *(Pinned in Task 5)*
4. **Lower WPM attempting to overwrite Personal Best, or >25 matches accumulating per user** → atomic Postgres transaction preserves higher PB and trims `recent_matches` strictly to `<= 25` rows. *(Pinned in Task 2)*
5. **`next build` or guest usage when `DATABASE_URL` / OAuth env vars are absent** → lazy DB initialization and optional OAuth provider wiring ensure static/guest pages build and render cleanly without crashing. *(Pinned in Task 2, Task 3, Task 8)*

---

## File Structure Map (Phase 2)

```text
typing-game/
├── .env.example
├── .github/workflows/ci.yml
├── packages/shared/src/
│   ├── crypto/hmac.ts                      # Web Crypto HMAC-SHA256 sign/verify (Node + Workers)
│   └── schemas/api.ts                      # Zod schemas for SP start/finish, leaderboard, preferences, profile
└── apps/web/
    ├── drizzle.config.ts
    ├── playwright.config.ts
    ├── drizzle/                            # Generated SQL migrations
    ├── e2e/smoke.spec.ts                   # Playwright E2E smoke suite
    └── src/
        ├── db/
        │   ├── schema.ts                   # Better Auth + user_preferences, user_stats, leaderboard_entries, recent_matches
        │   ├── index.ts                    # Lazy Neon Pool + Drizzle client
        │   └── settlement.ts               # Atomic settleMatchResult() + leaderboard/profile query helpers
        ├── lib/
        │   ├── auth.ts                     # Better Auth server instance (Drizzle PG + Google/GitHub OAuth)
        │   ├── auth-client.ts              # Better Auth React client (signIn, signOut, useSession)
        │   └── session.ts                  # Helper getServerSession() returning authenticated user or null
        ├── app/
        │   ├── api/
        │   │   ├── auth/[...all]/route.ts
        │   │   ├── singleplayer/start/route.ts
        │   │   ├── singleplayer/finish/route.ts
        │   │   ├── preferences/route.ts
        │   │   ├── leaderboard/route.ts
        │   │   └── profile/route.ts
        │   ├── leaderboard/page.tsx        # Live Global Leaderboard UI
        │   └── profile/page.tsx            # Signed-in Personal Bests & rolling 25-match history
        └── components/
            ├── AuthMenu.tsx                # Sign In (Google/GitHub) / User menu + Sign Out
            ├── LeaderboardView.tsx         # Filterable Global Leaderboard table + personal rank banner
            └── ProfileView.tsx             # Lifetime stats, PB cards, rolling 25-match table
```

---

## Tasks

### Task 1: Shared Web Crypto HMAC Helpers & Phase 2 API Schemas (`packages/shared`)

**Files:**
- Create: `packages/shared/src/crypto/hmac.ts`
- Create: `packages/shared/src/schemas/api.ts`
- Modify: `packages/shared/src/index.ts`
- Test: `packages/shared/src/crypto/__tests__/hmac.test.ts`, `packages/shared/src/schemas/__tests__/api.test.ts`

**Interfaces:**
- Consumes: `DifficultySchema`, `TypingModeSchema`, `TelemetrySummarySchema`, `VisualSettingsSchema`, `LayoutConfigSchema`, `CustomPresetsArraySchema`, `DisplayNameSchema`, `PlanSchema`
- Produces (exported from `@typing-game/shared`):
  - `signHmacSha256(payload: string, secret: string): Promise<string>` (hex digest via `globalThis.crypto.subtle`)
  - `verifyHmacSha256(payload: string, signatureHex: string, secret: string): Promise<boolean>` (constant-time byte comparison)
  - `createSignedToken<T>(data: T, secret: string): Promise<string>` and `verifySignedToken<T>(token: string, secret: string): Promise<T | null>` (base64url payload `.` hex HMAC)
  - API Zod schemas: `SinglePlayerStartRequestSchema`, `SinglePlayerStartResponseSchema`, `SinglePlayerTokenPayloadSchema`, `SinglePlayerFinishRequestSchema`, `SinglePlayerFinishResponseSchema`, `LeaderboardQuerySchema`, `LeaderboardEntryDtoSchema`, `LeaderboardResponseSchema`, `PreferencesUpdateRequestSchema`, `PreferencesResponseSchema`, `ProfileResponseSchema`

- [ ] **Step 1: Write failing unit tests for HMAC signing/verification and API schemas**
  Assert round-trip signing/verification, tampered payload rejection, wrong-secret rejection, malformed hex rejection, and valid/invalid cases for all Phase 2 API schemas (including `SinglePlayerFinishRequestSchema` bounds and `LeaderboardQuerySchema` defaults `difficulty: 'easy'`, `mode: 'single'`, `limit: 50` capped at `100`).
- [ ] **Step 2: Run `corepack pnpm --filter @typing-game/shared test` and confirm RED**
- [ ] **Step 3: Implement `hmac.ts`, `api.ts`, and re-export from `packages/shared/src/index.ts`**
  Use standard Web Crypto (`globalThis.crypto.subtle`) with zero Node-only `node:crypto` imports so Phase 3 Cloudflare Workers can reuse it verbatim.
- [ ] **Step 4: Run `corepack pnpm --filter @typing-game/shared test` and `corepack pnpm typecheck` and confirm GREEN**
- [ ] **Step 5: Commit**
  `git add packages/shared && git commit -m "feat(shared): add Web Crypto HMAC helpers and Phase 2 API schemas"`

---

### Task 2: Drizzle Schema, Neon Client & Atomic Bounded Settlement Layer (`apps/web`)

**Files:**
- Create: `apps/web/drizzle.config.ts`, `.env.example`
- Create: `apps/web/src/db/schema.ts`, `apps/web/src/db/index.ts`, `apps/web/src/db/settlement.ts`
- Modify: `apps/web/package.json` (add `drizzle-orm`, `@neondatabase/serverless`; devDeps `drizzle-kit`, `@electric-sql/pglite`; scripts `db:generate`, `db:migrate`)
- Test: `apps/web/src/db/__tests__/settlement.test.ts`

**Interfaces:**
- Consumes: `VisualSettings`, `LayoutConfig`, `CustomLayoutPreset`, `TelemetrySummary`, `Difficulty`, `Plan` from `@typing-game/shared`
- Produces:
  - Tables in `schema.ts`: `users`, `sessions`, `accounts`, `verifications`, `userPreferences`, `userStats`, `leaderboardEntries`, `recentMatches`
  - `getDb()` (lazy Neon `Pool` + Drizzle instance; throws descriptive error only when invoked without `DATABASE_URL` — never at module import/build time!)
  - `type DatabaseClient` (structural type compatible with both Neon Drizzle and PGlite Drizzle for real-Postgres testing)
  - `settleMatchResult(db: DatabaseClient, input: SettleMatchInput): Promise<SettleMatchOutput>` (`{ alreadySettled, isNewPersonalBest, isRanked, flagged, matchId }`)
  - `getLeaderboard(db: DatabaseClient, params: { difficulty: Difficulty; mode: 'single' | 'multiplayer'; limit: number; currentUserId?: string | null })`
  - `getUserProfile(db: DatabaseClient, userId: string)`

- [ ] **Step 1: Install DB dependencies and write failing real-Postgres (`@electric-sql/pglite`) integration tests**
  In `settlement.test.ts` (**Review Focus #4 & #5**):
  - Importing `db/index.ts` without `DATABASE_URL` does not throw; calling `getDb()` without `DATABASE_URL` throws a clear error.
  - Settling a ranked run (`isRanked: true`, `wpmTenths: 950`) inserts `recent_matches`, updates `user_stats`, and inserts `leaderboard_entries` (`isNewPersonalBest: true`).
  - Settling a slower ranked run (`wpmTenths: 820`) keeps `950` in `leaderboard_entries` (`isNewPersonalBest: false`) while still recording `recent_matches` and updating `user_stats.avg_wpm_tenths`.
  - Settling a faster ranked run (`wpmTenths: 1120`) updates `leaderboard_entries` to `1120` (`isNewPersonalBest: true`).
  - Settling an unranked (`isRanked: false`) or flagged (`flagged: true`) run records `recent_matches` and increments `games_played`, but NEVER inserts/updates `leaderboard_entries` or `multiplayer_wins`.
  - Replay with the same `matchId` returns `{ alreadySettled: true }` and does NOT double-increment `games_played`.
  - Settling **30 matches** for one user leaves **exactly 25 rows** in `recent_matches` (keeping the 25 newest) and **at most 6 rows** in `leaderboard_entries` across all `(difficulty, mode)` combinations!
  - `getLeaderboard` returns rows ordered by `best_wpm_tenths DESC, achieved_at ASC` and accurately computes `currentUserRank` even when the user is ranked beyond `limit`.
- [ ] **Step 2: Run `corepack pnpm --filter @typing-game/web test -- settlement.test.ts` and confirm RED**
- [ ] **Step 3: Implement `schema.ts`, `index.ts`, `settlement.ts`, `drizzle.config.ts`, `.env.example`, and generate initial Drizzle SQL migration**
- [ ] **Step 4: Run `corepack pnpm test` and `corepack pnpm typecheck` and confirm GREEN**
- [ ] **Step 5: Commit**
  `git add .env.example apps/web && git commit -m "feat(web): add Drizzle Neon schema and atomic bounded match settlement layer"`

---

### Task 3: Better Auth Integration (Google & GitHub OAuth) & Auth Navigation (`apps/web`)

**Files:**
- Create: `apps/web/src/lib/auth.ts`, `apps/web/src/lib/auth-client.ts`, `apps/web/src/lib/session.ts`
- Create: `apps/web/src/app/api/auth/[...all]/route.ts`
- Create: `apps/web/src/components/AuthMenu.tsx`
- Modify: `apps/web/package.json` (add `better-auth`, `@better-auth/drizzle-adapter`), `apps/web/src/components/AppNav.tsx`
- Test: `apps/web/src/lib/__tests__/auth-config.test.ts`, `apps/web/src/components/__tests__/AppNav.test.tsx`

**Interfaces:**
- Consumes: `getDb`, `schema` from `../db`; `usePreferences` from `./PreferencesProvider`
- Produces:
  - `getAuth()` (lazy Better Auth server instance using `drizzleAdapter(getDb(), { provider: "pg", schema })`, conditionally enabling `socialProviders.google` and `socialProviders.github` when their client ID/secret env vars are present)
  - `getServerSession(): Promise<AuthenticatedUser | null>` (`{ id, email, displayName, image, plan }`)
  - `authClient`, `useSession`, `signIn`, `signOut` in `auth-client.ts`
  - `<AuthMenu />` rendered in `AppNav.tsx`: shows Guest badge + clean `"Sign in"` dropdown (Google / GitHub) when logged out, or user display name linking to `/profile` + `"Sign out"` button when logged in.

- [ ] **Step 1: Write failing tests for lazy auth config and `AuthMenu`/`AppNav` signed-out vs. signed-in states**
  - **Review Focus #5:** Verify `buildAuthConfig` handles missing OAuth env vars cleanly without crashing and enables Google/GitHub providers when env vars are set.
  - Verify `AppNav` renders Guest badge + Sign In button when unauthenticated, and Profile link + Sign Out button when authenticated.
- [ ] **Step 2: Run `corepack pnpm --filter @typing-game/web test` and confirm RED**
- [ ] **Step 3: Implement `auth.ts`, `auth-client.ts`, `session.ts`, `/api/auth/[...all]/route.ts`, `AuthMenu.tsx`, and wire into `AppNav.tsx`**
- [ ] **Step 4: Run `corepack pnpm test && corepack pnpm typecheck && corepack pnpm build` and confirm GREEN**
- [ ] **Step 5: Commit**
  `git add apps/web && git commit -m "feat(web): integrate Better Auth (Google & GitHub OAuth) and AuthMenu in AppNav"`

---

### Task 4: Server-Authoritative Single Player Settlement API & Arena Wiring (`apps/web`)

**Files:**
- Create: `apps/web/src/app/api/singleplayer/start/route.ts`
- Create: `apps/web/src/app/api/singleplayer/finish/route.ts`
- Modify: `apps/web/src/components/TypingArena.tsx`, `apps/web/src/components/MatchResults.tsx`
- Test: `apps/web/src/app/api/singleplayer/__tests__/settlement-routes.test.ts`

**Interfaces:**
- Consumes: `createSignedToken`, `verifySignedToken`, `generatePrompt`, `calculateMetrics`, `MIN_RANKED_ACCURACY_BPS`, `MAX_PLAUSIBLE_WPM_TENTHS`, `SinglePlayerStartRequestSchema`, `SinglePlayerFinishRequestSchema` from `@typing-game/shared`; `getServerSession`, `getDb`, `settleMatchResult`
- Produces:
  - `POST /api/singleplayer/start` → `200 { token, sessionId, difficulty, promptSeed, issuedAt }` (`401` if unauthenticated)
  - `POST /api/singleplayer/finish` → `200 { settled, isNewPersonalBest, isRanked, flagged, wpmTenths, accuracyBps }` (`401` unauthenticated, `403` cross-user token mismatch, `400` invalid signature/expired/impossible duration, `409` duplicate `sessionId`)

- [ ] **Step 1: Write failing API integration tests (backed by PGlite) covering all security & settlement cases**
  - **Review Focus #1:** Rejects unauthenticated (`401`), cross-user token (`403`), and replay of an already-settled `sessionId` (`409 ALREADY_SETTLED`, `games_played` stays `1`).
  - **Review Focus #2:** Rejects tampered HMAC (`400`), `clientDurationMs > (now - issuedAt) + 500` (`400`), `clientDurationMs < 500` (`400`), and tokens older than 30 minutes (`400`).
  - Ranked run (`accuracyBps >= 8500`, `wpmTenths <= 2600`) sets PB and returns `{ isNewPersonalBest: true, isRanked: true }`.
  - Low-accuracy run (`accuracyBps < 8500`) settles to `recent_matches` (`isRanked: false`) without touching `leaderboard_entries`.
  - Implausible speed (`wpmTenths > 2600`) sets `flagged: true`, skips `leaderboard_entries`.
- [ ] **Step 2: Run `corepack pnpm --filter @typing-game/web test` and confirm RED**
- [ ] **Step 3: Implement `/api/singleplayer/start`, `/api/singleplayer/finish`, and wire signed-in settlement into `TypingArena.tsx` & `MatchResults.tsx`**
  Keep guest flow 100% local (zero fetch calls when unauthenticated) so all existing `TypingArena` tests stay pristine and zero-network! For signed-in users, show `"New Personal Best!"` / `"Saved to Profile"` status badge on `MatchResults`.
- [ ] **Step 4: Run `corepack pnpm test && corepack pnpm typecheck` and confirm GREEN**
- [ ] **Step 5: Commit**
  `git add apps/web && git commit -m "feat(web): add signed Single Player settlement API and wire Arena persistence"`

---

### Task 5: Server-Enforced Preferences & Pro Entitlement API (`/api/preferences`) (`apps/web`)

**Files:**
- Create: `apps/web/src/app/api/preferences/route.ts`
- Modify: `apps/web/src/components/PreferencesProvider.tsx`
- Test: `apps/web/src/app/api/preferences/__tests__/preferences-route.test.ts`

**Interfaces:**
- Consumes: `PreferencesUpdateRequestSchema`, `DEFAULT_VISUAL_SETTINGS`, `DEFAULT_LAYOUT_CONFIG` from `@typing-game/shared`; `getServerSession`, `getDb`
- Produces:
  - `GET /api/preferences` → `200 { visualSettings, activeLayout, customPresets, displayName, plan }` (`401` if unauthenticated)
  - `PUT /api/preferences` → `200` on valid free updates; **`403 { code: "PRO_REQUIRED" }`** when `user.plan !== 'pro'` attempts to save `activeLayout.presetId === 'custom'` or `customPresets.length > 0`.

- [ ] **Step 1: Write failing API tests (PGlite)**
  - **Review Focus #3:** Free user saving `visualSettings` and built-in `arena` layout succeeds (`200`) and persists; free user sending `activeLayout.presetId = "custom"` OR non-empty `customPresets` receives `403 { code: "PRO_REQUIRED" }` with DB unchanged.
  - Pro user (`plan = "pro"`) saving custom layout + up to 5 custom presets succeeds (`200`); 6 presets fails Zod validation (`400`).
- [ ] **Step 2: Run `corepack pnpm --filter @typing-game/web test` and confirm RED**
- [ ] **Step 3: Implement `/api/preferences` and wire authenticated hydration + background sync in `PreferencesProvider.tsx`**
  Expose dynamic `plan` from the authenticated session (`'free'` for guests) so Pro users automatically unlock real saving in `LayoutCustomizer`.
- [ ] **Step 4: Run `corepack pnpm test && corepack pnpm typecheck` and confirm GREEN**
- [ ] **Step 5: Commit**
  `git add apps/web && git commit -m "feat(web): add /api/preferences with server-enforced Pro layout entitlement"`

---

### Task 6: Live Global Leaderboard (`/api/leaderboard` & `/leaderboard`) (`apps/web`)

**Files:**
- Create: `apps/web/src/app/api/leaderboard/route.ts`
- Create: `apps/web/src/components/LeaderboardView.tsx`
- Modify: `apps/web/src/app/leaderboard/page.tsx`
- Test: `apps/web/src/components/__tests__/LeaderboardView.test.tsx`

**Interfaces:**
- Consumes: `LeaderboardQuerySchema`, `LeaderboardResponse` from `@typing-game/shared`; `getLeaderboard`, `getDb`, `getServerSession`
- Produces:
  - `GET /api/leaderboard?difficulty=easy|medium|hard&mode=single|multiplayer&limit=50`
  - `/leaderboard` interactive page with Difficulty pills (`Easy | Medium | Hard`), Mode tabs (`Solo | Multiplayer`), ranked table (Rank, Player, Net WPM, Accuracy %, Date), current user's personal rank highlight bar, clean empty state, and non-blocking guest sign-in CTA.

- [ ] **Step 1: Write failing component & route tests for `LeaderboardView`**
  Verify switching difficulty (`Easy` → `Hard`) and mode (`Solo` → `Multiplayer`) fetches the right query params, renders formatted WPM (`112.4`) and accuracy (`98.2%`), highlights the current user's rank banner, and shows a clean empty state when no scores exist yet.
- [ ] **Step 2: Run `corepack pnpm --filter @typing-game/web test` and confirm RED**
- [ ] **Step 3: Implement `/api/leaderboard`, `LeaderboardView.tsx`, and replace placeholder `apps/web/src/app/leaderboard/page.tsx`**
- [ ] **Step 4: Run `corepack pnpm test && corepack pnpm typecheck && corepack pnpm build` and confirm GREEN**
- [ ] **Step 5: Commit**
  `git add apps/web && git commit -m "feat(web): build live Global Leaderboard API and filterable /leaderboard page"`

---

### Task 7: User Profile & Rolling 25-Match History (`/api/profile` & `/profile`) (`apps/web`)

**Files:**
- Create: `apps/web/src/app/api/profile/route.ts`
- Create: `apps/web/src/components/ProfileView.tsx`
- Create: `apps/web/src/app/profile/page.tsx`
- Test: `apps/web/src/components/__tests__/ProfileView.test.tsx`

**Interfaces:**
- Consumes: `ProfileResponse` from `@typing-game/shared`; `getUserProfile`, `getDb`, `getServerSession`
- Produces:
  - `GET /api/profile` (`401` if unauthenticated; `200` returning `{ user, stats, personalBests, recentMatches }`)
  - `/profile` page showing signed-in user info, lifetime stats (`games_played`, `avg_wpm`, `total_words_typed`, `multiplayer_wins`), Personal Best cards across `Easy / Medium / Hard`, and rolling 25-match history table (with Ranked/Unranked badges); shows clean sign-in prompt if visited while logged out.

- [ ] **Step 1: Write failing component tests for `ProfileView`**
  Verify guest state shows sign-in prompt, and signed-in state renders lifetime stats, 3 difficulty PB cards (with `—` for unset difficulties), and match history rows with Ranked/Unranked badges.
- [ ] **Step 2: Run `corepack pnpm --filter @typing-game/web test` and confirm RED**
- [ ] **Step 3: Implement `/api/profile`, `ProfileView.tsx`, and `apps/web/src/app/profile/page.tsx`**
- [ ] **Step 4: Run `corepack pnpm test && corepack pnpm typecheck && corepack pnpm build` and confirm GREEN**
- [ ] **Step 5: Commit**
  `git add apps/web && git commit -m "feat(web): add /api/profile and signed-in Profile & 25-match History page"`

---

### Task 8: Playwright E2E Smoke Suite & GitHub Actions CI Workflow

**Files:**
- Create: `apps/web/playwright.config.ts`, `apps/web/e2e/smoke.spec.ts`
- Create: `.github/workflows/ci.yml`
- Modify: `apps/web/package.json` (add `@playwright/test` devDep + `"test:e2e": "playwright test"`), root `package.json` (add `"test:e2e"` script)

**Interfaces:**
- Consumes: Live built Next.js app (`corepack pnpm --filter @typing-game/web start`)
- Produces:
  - Playwright E2E smoke tests covering: (1) guest loads `/`, types a prompt to completion or switches difficulties + `Tab`+`Enter` restarts cleanly; (2) `/settings` theme switch updates Live Text Preview and Pro Layout Preview opens `"Pro Layout — Coming Soon"` modal on Save; (3) `/leaderboard` renders filter tabs cleanly without errors even with no DB configured (**Review Focus #5**).
  - `.github/workflows/ci.yml`: runs on PR & push to `main` — `corepack pnpm install --frozen-lockfile`, `corepack pnpm test`, `corepack pnpm typecheck`, `corepack pnpm build`, and Playwright Chromium E2E smoke tests.

- [ ] **Step 1: Install `@playwright/test`, configure `playwright.config.ts`, and write `apps/web/e2e/smoke.spec.ts`**
- [ ] **Step 2: Run Playwright E2E locally against production build (`corepack pnpm build && corepack pnpm test:e2e`) and verify GREEN**
- [ ] **Step 3: Add `.github/workflows/ci.yml` and validate YAML syntax**
- [ ] **Step 4: Run full workspace verification (`corepack pnpm test && corepack pnpm typecheck && corepack pnpm build`)**
- [ ] **Step 5: Commit**
  `git add .github package.json apps/web && git commit -m "ci: add Playwright E2E smoke suite and GitHub Actions CI workflow"`
