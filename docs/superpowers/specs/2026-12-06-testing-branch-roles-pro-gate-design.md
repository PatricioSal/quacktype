# Testing Branch, Roles & Pro Layout Gate — Short Design Spec

> **Status:** Ready for Approval  
> **Date:** 2026-12-06  
> **Size:** Small Change

---

## 1. Intent & Why

1. **Safer release workflow:** Keep `main` clean for production deployments by doing ongoing work on a `testing` branch first, with Vercel preview builds staying read-only / static (no writes to the production Neon database).
2. **Role & premium entitlement foundation:** Add an `admin` role alongside the existing `plan` (`free` | `pro`) so the owner account (`owner@example.com`) has full access across all current and future premium/admin features, while non-premium users can no longer use the Pro Layout Preview Sandbox to try out custom modular layouts.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Git `testing` branch + CI:** Create and work from `testing` (branched from current `feat/compliance-basics` so compliance work is tested before `main`), and run [.github/workflows/ci.yml](../../../.github/workflows/ci.yml) on both `testing` and `main`.
- **Static preview safeguard:** Guard database access in `apps/web/src/db/index.ts` so `VERCEL_ENV === "preview"` (or explicit `STATIC_TEST_MODE=true`) treats the database as disconnected—keeping preview deployments purely static/localStorage without touching Neon `main`.
- **User `role` column (`user` | `admin`):**
  - Add `role` to `users` in Postgres via a Drizzle migration (`text("role").notNull().default("user")`).
  - Expose `role` through Better Auth (`USER_ADDITIONAL_FIELDS` with `input: false` so clients can never self-assign), `getServerSession`, `useAuthSession`, `/api/preferences`, and `/api/profile`.
  - Add a shared `hasProAccess({ plan, role })` helper in `@typing-game/shared` (`plan === "pro" || role === "admin"`) and use it authoritatively on server (`/api/preferences`) and client (`PreferencesProvider`, `LayoutCustomizer`, `ProfileView`).
- **Remove Pro Preview Mode (Option 1):**
  - On `/settings`, guests and free users keep full access to Visual Settings and the two built-in free presets (`Minimal`, `Arena`).
  - Remove the "Preview Pro Layout" sandbox button, the Solo Arena preview banner/carry-over, and the nav "Pro Preview" pill for non-Pro users.
  - Keep the 5 Modular Layout Controls visible but locked with a `Pro` indicator (and wireframe showing their active preset); Pro & Admin users can freely edit controls and click **Save Custom Layout**.
- **Owner promotion & SQL guide:**
  - Promote `owner@example.com` to `role = 'admin'` in Neon `main` (leaving `test-user@example.com` as `user` / `free` for testing).
  - Document a concise Neon SQL Admin Cheat Sheet (`docs/admin-db-guide.md`) for searching users and updating `role` / `plan`.

### Non-Goals (Deferred)
- Building an `/admin` web dashboard UI (deferred until admin workflows are decided).
- Creating a separate Neon database branch for `testing`.
- Payment / Stripe checkout flows.

### Anti-Goals
- Never allow clients to set `role` or `plan` during signup or profile/preference updates (`input: false` + server DB lookup).
- Never delete or modify `test-user@example.com` or other user data unintentionally.

---

## 3. Approaches Considered

1. **Keep `plan` (`free` | `pro`) + add `role` (`user` | `admin`) *(Chosen)***
   - Separates billing/subscription tier (`plan`) from staff/owner privilege (`role`).
   - Shared `hasProAccess` helper grants full Pro access to `pro` and `admin`.
   - Minimal churn to existing `plan` code/tests and clean path for future Stripe sync + `/admin` routes.
2. **Replace `plan` with a single `role` (`free` | `premium` | `admin`)**
   - Mixes subscription billing state with admin privileges and requires renaming `plan` across schema, API contracts, and existing tests. Rejected.

---

## 4. Key Calls & What's Left to Implementation

- **Admin badge on Profile:** Show an `Admin` badge (alongside or instead of `Free`) in `ProfileView` when `role === "admin"`, and show `"Admin · Full Access"` in `LayoutCustomizer` for admins so it's immediately obvious full access is active.
- **Admin editing custom layouts:** Admins and Pro users edit the 5 controls directly and click **Save Custom Layout** (persisted via `/api/preferences`, with a **Reset** or selecting a built-in preset to discard unsaved edits).
- **Database migration safety:** Generate a proper Drizzle migration (`0001_*.sql`) and apply it using the direct/unpooled Neon connection (or Neon MCP SQL) before promoting `owner@example.com`.
- **Untracked `apps/web/AGENTS.md`:** Leave untouched unless asked.
