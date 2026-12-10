<div align="center">
  <img src="apps/web/src/app/icon.svg" alt="QuackType logo" width="56" height="56" />
  <h1>QuackType</h1>
  <p>Keyboard-first typing sprints and 4-player live duck races, live at <a href="https://quacktype.com">quacktype.com</a>.</p>
</div>

QuackType is a competitive typing game built around Strict Word Lock and 4-player WebSocket races on Cloudflare Durable Objects. You can practice solo as a guest without an account, or sign in to save personal bests, rank on global leaderboards, view player histories, and add friends.

## What it does

- Solo sprints cover Easy (30 words), Medium (45 words), and Hard (passage) prompts with a live WPM and accuracy HUD, a post-sprint WPM sparkline, and HMAC-signed server settlement for signed-in accounts.
- Live 4-player duck races run on Cloudflare Durable Objects with public matchmaking rooms, 6-character private invite codes, a Pacer Bot at 50, 80, or 110 WPM, a persistent room tab across navigation, and a 3-second countdown overlay with Web Audio beeps.
- Global leaderboards rank verified sprints (minimum 85.0% accuracy) across every difficulty and mode, showing a top-3 spotlight and your personal rank.
- Public player profiles at `/players/[userId]` show display name, duck look, join month, clean stats, personal bests, and recent solo or public matches. You can search players by display name on `/leaderboard` and `/friends`, or flip your account to private in Profile and Settings.
- Mutual friends at `/friends` let signed-in players send, accept, cancel, decline, and remove friend requests. Reverse requests accept automatically, and private profiles hide their stats from friend lists.
- Customization options include 5 built-in page themes, a custom theme builder, theme-independent duck finishes and accessories, a 150 WPM skill-unlocked Cyber Duck, 4 Web Audio keystroke sound packs (including a hidden 15-click Quack pack), and an optional $5 Supporter Pack or tips ($1 to $500) via Stripe.

## Architecture

```mermaid
flowchart LR
  Browser["Browser (Next.js App)"] -->|"HTTPS / Auth / REST"| Web["Next.js 16 (Vercel)"]
  Web -->|"Drizzle ORM + Better Auth"| DB[("Neon Postgres")]
  Web -->|"Checkout + Webhooks"| Stripe["Stripe"]
  Browser <-->|"WebSocket (JWT)"| Worker["Cloudflare Workers (RoomDO + LobbyDirectoryDO)"]
  Worker -->|"HMAC-Signed Settlement"| Web
```

## Monorepo layout

| Path | Package | Purpose |
| --- | --- | --- |
| `apps/web` | `@typing-game/web` | Next.js 16 web app, API routes, Better Auth, Drizzle schema/migrations, Stripe billing, Vitest & Playwright suites |
| `apps/realtime` | `@typing-game/realtime` | Cloudflare Worker and Durable Objects (`RoomDO`, `LobbyDirectoryDO`) for 4-player live races |
| `packages/shared` | `@typing-game/shared` | Shared Zod DTOs, typing engine, prompt generator, PRNG, WPM metrics, and HMAC/JWT crypto helpers |
| `docs` | None | Design specs, implementation plans, admin DB notes, and marketing assets |

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 16, React 19, Tailwind CSS v4 |
| Database & ORM | Neon Postgres, Drizzle ORM, PGlite (tests) |
| Authentication | Better Auth (email/password, GitHub, Google) |
| Realtime | Cloudflare Workers, Durable Objects, WebSockets |
| Payments | Stripe Checkout & signed webhooks |
| Testing | Vitest, Testing Library, PGlite, Playwright |

## Local development

Prerequisites: Node.js 20+ and Corepack (`pnpm@12.26.0`).

1. Install workspace dependencies:

   ```powershell
   corepack pnpm install
   ```

2. Copy `.env.example` to `.env.local` and fill in the environment variables you need. Guest solo typing runs even without a database or Stripe keys.

3. Apply database migrations once `DATABASE_URL` is configured:

   ```powershell
   corepack pnpm --filter @typing-game/web db:migrate
   ```

4. Start the web app (`http://localhost:3000`) and the realtime worker (`http://127.0.0.1:8787`) in separate terminals:

   ```powershell
   corepack pnpm dev
   corepack pnpm dev:realtime
   ```

## Environment variables

| Variable | Required for | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Persistence, auth, leaderboards, friends | Pooled Neon Postgres connection string |
| `BETTER_AUTH_SECRET` | Authentication | 32+ random characters outside tests |
| `BETTER_AUTH_URL` | Authentication | Base URL of the web app (`http://localhost:3000` locally) |
| `NEXT_PUBLIC_APP_URL` | Client links & redirects | Public app origin |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub OAuth | Optional; omit to disable GitHub sign-in |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth | Optional; omit to disable Google sign-in |
| `SINGLEPLAYER_SIGNING_SECRET` | Signed solo settlement | Independent 32+ byte random secret |
| `NEXT_PUBLIC_REALTIME_URL` | Multiplayer client | Worker URL (`http://127.0.0.1:8787` locally) |
| `REALTIME_ALLOWED_ORIGINS` | Worker origin check | Comma-separated allowed origins |
| `REALTIME_JWT_SECRET` | Multiplayer auth | Independent 32+ byte secret shared with Worker |
| `INTERNAL_SETTLEMENT_SECRET` | Worker-to-web settlement | Independent 32+ byte HMAC secret shared with Worker |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Supporter Pack & tips | Optional; billing turns off when unset |

## Scripts and tests

| Command | Scope | What it runs |
| --- | --- | --- |
| `corepack pnpm typecheck` | All packages | TypeScript `--noEmit` across `shared`, `realtime`, and `web` |
| `corepack pnpm test` | All packages | Vitest unit, PGlite DB, route security, Durable Object, and UI tests |
| `corepack pnpm test:e2e` | `apps/web` | Playwright end-to-end tests |
| `corepack pnpm build` | All packages | Worker typecheck and Next.js production build |
| `corepack pnpm --filter @typing-game/web db:generate` | `apps/web` | Generate Drizzle SQL migrations |
| `corepack pnpm --filter @typing-game/web db:migrate` | `apps/web` | Apply Drizzle migrations to Postgres |
| `corepack pnpm --filter @typing-game/realtime deploy:production` | `apps/realtime` | Deploy the Cloudflare Worker to production |

## Privacy and security

Guest preferences stay in browser `localStorage` and write nothing to Postgres. Signed-in public profiles and friend lists query strict non-PII column allowlists: email addresses, raw OAuth names, OAuth avatar URLs, subscription plans, roles, private room matches, flagged runs, and keystroke telemetry are never returned publicly. Endpoints enforce per-request CSP nonces, same-origin checks on mutating routes, Postgres-backed rate limits, uniform `404 PLAYER_NOT_FOUND` anti-enumeration responses, and cascading account deletion from `/profile`.
