# Testing Branch, Roles & Pro Layout Gate Implementation Plan

> **For agentic workers:** Follow task-by-task with TDD and frequent commits on the `testing` branch. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Separate a `testing` Git branch with CI and a static Vercel preview DB guard, add a `role` (`"user" | "admin"`) column alongside `plan` (`"free" | "pro"`) with full Pro access for admins, remove Pro Layout Preview Mode for non-Pro users, promote `owner@example.com` to `admin` in Neon, and document a Neon SQL admin cheat sheet.

**Architecture:** `packages/shared` defines `UserRoleSchema`, `hasProAccess`, and updated API response schemas. `apps/web` adds `users.role` via a Drizzle migration, enforces `hasProAccess` authoritatively from Postgres in `/api/preferences`, guards `db/index.ts` against writes/reads on Vercel preview deployments (`VERCEL_ENV === "preview"` or `STATIC_TEST_MODE="true"`), and removes the client-side Pro Preview Sandbox so non-Pro users only use the two built-in free presets while Pro/Admin users edit and persist custom layouts directly.

**Tech Stack:** Next.js 16, React 19, TypeScript, Zod, Drizzle ORM + Neon Postgres (PGlite for tests), Better Auth, Vitest, Playwright, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-06-testing-branch-roles-pro-gate-design.md`

## Global Constraints

- Never modify or push directly to `main`; all commits land on `testing`.
- Leave untracked `apps/web/AGENTS.md` untouched.
- Never allow clients to self-assign `role` or `plan` (`input: false` in Better Auth, forced `"user"` / `"free"` on user creation, authoritative Postgres lookup on every privileged mutation).
- Promote only `owner@example.com` to `role = 'admin'` in Neon `main`; leave `test-user@example.com` untouched as `user` / `free`.

## Review Focus

1. **Client privilege escalation:** A client sends `role: "admin"` on signup or has a stale session claiming `role: "admin"` when Postgres says `"user"` -> signup forces `"user"`, and `PUT /api/preferences` rejects custom layouts with `403 PRO_REQUIRED`.
2. **LocalStorage custom-layout tampering:** A guest or free user manually writes a `"custom"` layout into `localStorage` -> `PreferencesProvider` sanitizes `activeLayout` back to a built-in preset so free users never render custom layouts.
3. **Preview deployment DB leak:** Vercel Preview sets `VERCEL_ENV="preview"` alongside a shared `DATABASE_URL` -> `hasDatabaseUrl()` returns `false` and `getDb()` throws before connecting so preview deployments stay strictly static.
4. **Admin with `plan: "free"`:** An admin account whose `plan` is `"free"` still passes `hasProAccess` -> `PUT /api/preferences` persists custom layouts (`200`), and `/settings` unlocks all 5 controls with an `"Admin · Full Access"` badge.
5. **Migration backward compatibility:** Existing Neon `users` rows have no `role` value prior to migration -> `ALTER TABLE "users" ADD COLUMN "role" text DEFAULT 'user' NOT NULL` backfills existing rows safely without downtime or null errors.

---

### Task 1: Create `testing` Git branch, update CI, and add static preview DB guard

**Files:**
- Modify: `.github/workflows/ci.yml`
- Modify: `apps/web/src/db/index.ts`
- Test: `apps/web/src/db/__tests__/settlement.test.ts`

**Interfaces:**
- Produces: `isStaticTestMode(env?: NodeJS.ProcessEnv): boolean` and updated `hasDatabaseUrl(): boolean` / `getDb(): AppDatabase` in `apps/web/src/db/index.ts`.

- [ ] **Step 1:** Create and switch to `testing` branch from current `feat/compliance-basics`, commit design spec & plan.
- [ ] **Step 2:** Update `.github/workflows/ci.yml` so `push` and `pull_request` both target `branches: [main, testing]`.
- [ ] **Step 3:** Add failing tests in `apps/web/src/db/__tests__/settlement.test.ts` verifying `VERCEL_ENV="preview"` and `STATIC_TEST_MODE="true"` disable `hasDatabaseUrl()` and block `getDb()` even when `DATABASE_URL` is set, while `VERCEL_ENV="production"` still allows DB access.
- [ ] **Step 4:** Implement `isStaticTestMode` and guard `hasDatabaseUrl()` / `getDb()` in `apps/web/src/db/index.ts`.
- [ ] **Step 5:** Run `pnpm --filter @typing-game/web test src/db/__tests__/settlement.test.ts` -> PASS. Commit.

---

### Task 2: Add `UserRoleSchema`, `hasProAccess`, and updated API response schemas in `@typing-game/shared`

**Files:**
- Modify: `packages/shared/src/schemas/settings.ts`
- Modify: `packages/shared/src/schemas/api.ts`
- Test: `packages/shared/src/schemas/__tests__/settings.test.ts`
- Test: `packages/shared/src/schemas/__tests__/api.test.ts`

**Interfaces:**
- Produces:
  - `UserRoleSchema = z.enum(["user", "admin"])`, `type UserRole`
  - `hasProAccess(identity: { plan?: Plan | null; role?: UserRole | null } | null | undefined): boolean`
  - `PreferencesResponseSchema` with `role: UserRoleSchema`
  - `ProfileResponseSchema.shape.user` with `role: UserRoleSchema`

- [ ] **Step 1:** Write failing tests in `settings.test.ts` (`UserRoleSchema`, `hasProAccess` truth table) and `api.test.ts` (`role` in `PreferencesResponseSchema` & `ProfileResponseSchema`).
- [ ] **Step 2:** Run `pnpm --filter @typing-game/shared test` -> FAIL.
- [ ] **Step 3:** Implement exports in `packages/shared/src/schemas/settings.ts` and `packages/shared/src/schemas/api.ts`.
- [ ] **Step 4:** Run `pnpm --filter @typing-game/shared test` -> PASS. Commit.

---

### Task 3: Add `users.role` Drizzle schema, generate SQL migration, and wire Auth / Session / Server APIs

**Files:**
- Modify: `apps/web/src/db/schema.ts`
- Create: `apps/web/drizzle/0001_*.sql` (and Drizzle meta files via `drizzle-kit generate`)
- Modify: `apps/web/src/lib/auth.ts`
- Modify: `apps/web/src/lib/session.ts`
- Modify: `apps/web/src/lib/auth-client.ts`
- Modify: `apps/web/src/lib/preferences-service.ts`
- Modify: `apps/web/src/db/settlement.ts`
- Test: `apps/web/src/lib/__tests__/auth-config.test.ts`, `apps/web/src/app/api/preferences/__tests__/preferences-route.test.ts`, `apps/web/src/app/api/profile/__tests__/profile-route.test.ts`, `apps/web/src/db/__tests__/settlement.test.ts`, `apps/web/src/db/__tests__/account-deletion.test.ts`

**Interfaces:**
- Consumes: `UserRole`, `hasProAccess` from `@typing-game/shared`.
- Produces: `AuthenticatedUser` with `role: UserRole`, `USER_ADDITIONAL_FIELDS.role` (`input: false`), authoritative `role` returned by `/api/preferences` and `/api/profile`.

- [ ] **Step 1:** Add `role: text("role").$type<UserRole>().notNull().default("user")` to `users` in `apps/web/src/db/schema.ts` and generate Drizzle migration with `pnpm --filter @typing-game/web exec drizzle-kit generate`.
- [ ] **Step 2:** Update `auth.ts`, `session.ts`, `auth-client.ts`, `preferences-service.ts`, and `settlement.ts` to expose `role` and authorize Pro layout mutations via `hasProAccess({ plan, role })` read from Postgres.
- [ ] **Step 3:** Update and expand server unit/integration tests covering admin full access with `plan: "free"`, stale session claiming `role: "admin"` rejected when Postgres says `"user"`, and `USER_ADDITIONAL_FIELDS.role` having `input: false`.
- [ ] **Step 4:** Run server tests -> PASS. Commit.

---

### Task 4: Remove Pro Preview Mode for non-Pro users & wire Admin/Pro UI

**Files:**
- Modify: `apps/web/src/components/PreferencesProvider.tsx`
- Modify: `apps/web/src/components/LayoutCustomizer.tsx`
- Modify: `apps/web/src/components/AppNav.tsx`
- Modify: `apps/web/src/components/TypingArena.tsx`
- Modify: `apps/web/src/components/ProfileView.tsx`
- Test: `apps/web/src/components/__tests__/PreferencesProvider.test.tsx`, `SettingsAndLayout.test.tsx`, `TypingArena.test.tsx`, `AppNav.test.tsx`, `ProfileView.test.tsx`, `apps/web/e2e/smoke.spec.ts`

**Interfaces:**
- Consumes: `hasProAccess`, `UserRole` from `@typing-game/shared`, `useAuthSession()` returning `user.role`.
- Produces: `PreferencesContextValue` with `role: UserRole`, `canCustomizeLayout: boolean` (removing `isPreviewingPro`, `previewLayout`, `startProPreview`, `updatePreviewLayout`, `cancelProPreview`).

- [ ] **Step 1:** Update `PreferencesProvider.tsx` to track `role` + `canCustomizeLayout = hasProAccess({ plan, role })`, remove Pro Preview sandbox state, and sanitize `activeLayout` to `DEFAULT_LAYOUT_CONFIG` if `!canCustomizeLayout` and `layout.presetId === "custom"`.
- [ ] **Step 2:** Update `LayoutCustomizer.tsx` (Option 1): keep `Minimal` / `Arena` free presets; remove "Preview Pro Layout" button, preview banner, and "Pro Layout — Coming Soon" modal; keep 5 controls locked with `Pro` badge for free/guests; unlock controls + local draft editing + "Save Custom Layout" + "Reset" for Pro & Admin users (with `"Admin · Full Access"` badge for admins).
- [ ] **Step 3:** Clean up `AppNav.tsx` (remove `"Pro Preview"` pill) and `TypingArena.tsx` (remove preview banner and `RaceTrackPreviewSlot`).
- [ ] **Step 4:** Update `ProfileView.tsx` to display an `"Admin"` badge when `profile.user.role === "admin"`.
- [ ] **Step 5:** Update unit, component, and Playwright E2E tests (including tests proving free/guest cannot unlock Pro controls, localStorage `"custom"` tampering is neutralized, and admin with `plan: "free"` unlocks & saves custom layouts).
- [ ] **Step 6:** Run `pnpm test`, `pnpm typecheck`, `pnpm build` -> PASS. Commit.

---

### Task 5: Apply migration to Neon `main`, promote `owner@example.com` to `admin`, and add `docs/admin-db-guide.md`

**Files:**
- Create: `docs/admin-db-guide.md`
- Neon DB (`<your-neon-project-id>`, branch `main`): apply `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "role" text DEFAULT 'user' NOT NULL;` and promote `owner@example.com` to `admin`.

- [ ] **Step 1:** Check Neon `users` table schema & apply the exact migration SQL via Neon MCP `run_sql`.
- [ ] **Step 2:** Promote `owner@example.com` to `role = 'admin'` and verify `SELECT id, name, email, plan, role FROM users ORDER BY created_at ASC;` shows only `owner@example.com` as `admin` and `test-user@example.com` as `user` / `free`.
- [ ] **Step 3:** Create `docs/admin-db-guide.md` with clear copy-paste Neon SQL queries for searching users, promoting/demoting `admin` and `pro`, and checking existing admins. Commit.

---

### Task 6: Full verification, independent subagent review & testing, and push `testing`

- [ ] **Step 1:** Run full local verification: `pnpm test`, `pnpm typecheck`, `pnpm build`, and `pnpm test:e2e`.
- [ ] **Step 2:** Dispatch independent subagents to review the full diff (`main..testing`) for security, entitlement bypasses, static preview mode isolation, and edge-case test coverage.
- [ ] **Step 3:** Address any findings, re-verify all commands freshly (`pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm test:e2e`), and push `testing` to `origin` (leaving `main` untouched).
