# Phase 3 — Real-Time Multiplayer (Cloudflare Durable Objects) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build real-time 4-player competitive typing matches powered by Cloudflare Workers + SQLite-backed Durable Objects (`RoomDO` with WebSocket Hibernation API + `LobbyDirectoryDO`), bridged to `apps/web` via HS256 JWT auth tokens and HMAC-signed server-authoritative match settlement, with live `/multiplayer` and `/room/[code]` UIs, Durable Object actor tests, and 2-tab Playwright E2E coverage.

**Architecture:** `packages/shared` defines all multiplayer constants (`MAX_PLAYERS = 4`), unambiguous 6-char room codes, Web Crypto HS256 JWT helpers, settlement HMAC signing helpers, and Zod schemas for WebSocket + REST messages. `apps/realtime` runs a Cloudflare Worker routing REST lobby calls to `LobbyDirectoryDO` and room WebSockets to per-room `RoomDO` actors (using first-message `hello` authentication so browsers receive structured `ROOM_FULL` / `UNAUTHORIZED` / `ROOM_NOT_FOUND` errors rather than opaque `1006` upgrade failures). `apps/web` mints short-lived JWTs (`/api/realtime/token`), settles authenticated multiplayer results idempotently (`/api/internal/matches/settle`), allows the realtime origin in CSP `connect-src`, and renders `/multiplayer` and `/room/[code]` using the existing `strict_word_lock` typing engine and `LayoutConfig` preferences.

**Tech Stack:** Node 24 LTS, `corepack pnpm`, Cloudflare Workers, Wrangler 4 (`wrangler@^4.172.0`), `@cloudflare/workers-types`, `@cloudflare/vitest-pool-workers@^0.23.0`, Vitest 4, Next.js 16 (App Router), Drizzle ORM + Neon PostgreSQL (`@electric-sql/pglite` in tests), Playwright, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-04-typing-game-design.md` *(updated with `MAX_PLAYERS = 4` per user direction)*

---

## Global Constraints

- **Windows PowerShell & Branching:** Use `corepack pnpm` and forward slashes in code/imports. Target the `testing` branch (never push Phase 3 work directly to `main`). Keep Cloudflare Workers deployment local/CI-verified first until the user verifies on `testing`.
- **Room Capacity (User Override):** Hard cap of **`MAX_PLAYERS = 4`** active racers and total connected slots per room (changed from 8 to reduce server/broadcast load).
- **Room Codes:** 6 characters from unambiguous alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (excludes `0, O, 1, I`).
- **Multiplayer Typing Rules:** Strict Word Lock (`strict_word_lock`) — `Space` blocked on typos/incomplete words; sprint finishes only when `correctChars === prompt.length`.
- **Room Lifecycle Timers:**
  - Countdown: `3_000 ms` (`3, 2, 1, GO!`).
  - Public room auto-start: `10_000 ms` once `>= 2` human players present; accelerates to `3_000 ms` at `4/4`; cancels back to `waiting` if human count drops `< 2`.
  - Max race duration: `180_000 ms` (3 minutes).
  - Disconnect grace window mid-race: `10_000 ms` (`reconnecting` badge -> same `playerId` restores state; expiry -> `DNF`).
  - Public room post-match podium timer: `15_000 ms` (`>= 2` humans remain -> reset `finished -> waiting`, promote spectators, re-register in `LobbyDirectoryDO`; `<= 1` human remains -> close room, notify remaining player to re-queue, deregister).
  - Idle cleanup alarm: `300_000 ms` (5 minutes) after empty or idle `finished` -> deregister from `LobbyDirectoryDO` and clear DO storage.
  - Progress sync throttle: client sends `progress` at most once per completed word or every `250 ms`; `RoomDO` enforces a hard **10 messages/sec per socket** rate limit (dropping/closing abusive clients).
- **Pacer Bot:** Target speeds `50 | 80 | 110 WPM` with jittered per-word cadence; always **unranked** (`pacerBotEnabled = true`). Triggering "Race vs. Pacer Bot" in a public room **immediately delists** the room from `LobbyDirectoryDO` before transitioning state.
- **Auth & Settlement Security:**
  - `POST /api/realtime/token`: authenticated users only (`401` for guests); mints 10-minute HS256 JWT signed with `REALTIME_JWT_SECRET` (`{ sub, name, isGuest: false, plan, role, iat, exp }`).
  - `POST /api/internal/matches/settle`: verifies `X-Timestamp` (within `±60_000 ms`) and `X-Signature: sha256=<hex-hmac>` over `${timestamp}.${rawBody}` using `INTERNAL_SETTLEMENT_SECRET`.
  - Idempotency key in `recent_matches.id`: `${matchId}:${userId}` (no DB schema migration required).
  - Ranked rule: `isRanked = humanPlayerCount >= 2 && !pacerBotEnabled && !flagged` (`flagged = wpmTenths > 2600`). `multiplayer_wins` increments **only** when `roomType === "public" && placement === 1 && isRanked`.
  - `RoomDO` retries failed settlement HTTP calls up to **3 times** with exponential backoff (`1s`, `2s`, `4s`) persisted via DO storage + alarm.
- **Zero Login Wall:** Guests can Quick Play, browse public rooms, create/join private rooms, and race the Pacer Bot with `guestId` + `displayName` from `localStorage`.

## Review Focus

1. **CSP blocking WebSocket or REST requests to `apps/realtime`** → `apps/web/next.config.ts` currently hardcodes `connect-src 'self'`. Derive HTTP + WS origins from `NEXT_PUBLIC_REALTIME_URL` (plus local `127.0.0.1:8787` / `localhost:8787` in non-prod) without loosening `script-src`/`default-src`. *(Pinned in Task 4 & Task 9)*
2. **Public room Pacer Bot race leaking into Quick Match** → Triggering Pacer Bot in a public room must synchronously delist from `LobbyDirectoryDO` before starting so concurrent `POST /public/quick-match` requests never route new humans into a bot session as spectators. *(Pinned in Task 6)*
3. **Mid-race disconnect grace / DNF stall & transient settlement failure** → A disconnected racer holds their slot for 10s (`reconnecting`), restores cleanly if returning with the same `playerId`, or becomes `DNF` at 10s so remaining players finish cleanly; failed settlement HTTP 5xx retries via DO alarm up to 3 times without double-recording settled players. *(Pinned in Task 5 & Task 6)*
4. **Abusive WebSocket flooding, forged finish claims, or replayed HMAC requests** → `RoomDO` enforces 10 msg/sec per socket, computes elapsed race time strictly from server `raceStartedAt` and verifies `correctChars === prompt.length`, rejects expired/tampered JWTs (`4001`), and `/api/internal/matches/settle` rejects timestamps outside `±60s` or mismatched signatures (`401`). *(Pinned in Task 1, Task 3, Task 5)*
5. **5th player joining a full 4-player room or late joiner during countdown/racing** → 5th client receives `{ type: "error", code: "ROOM_FULL" }` and close code `4009`; `< 4` clients joining mid-countdown/racing enter as `spectator` (cannot submit `progress`/`finish`) and auto-promote to `racer` on Rematch/reset. *(Pinned in Task 5 & Task 6)*

---

## File Structure Map (Phase 3)

```text
typing-game/
├── .env.example                                     # Add NEXT_PUBLIC_REALTIME_URL, REALTIME_ALLOWED_ORIGINS
├── .github/workflows/ci.yml                         # Verify apps/realtime tests/typecheck + multiplayer E2E
├── package.json                                     # Add dev:realtime script
├── packages/shared/src/
│   ├── crypto/
│   │   ├── jwt.ts                                   # Web Crypto HS256 JWT sign/verify + settlement header sign/verify
│   │   └── __tests__/jwt.test.ts
│   ├── schemas/
│   │   ├── multiplayer.ts                           # MAX_PLAYERS=4, room codes, WS messages, room snapshot, settlement DTOs
│   │   └── __tests__/multiplayer.test.ts
│   └── index.ts                                     # Export jwt + multiplayer modules
├── apps/realtime/
│   ├── package.json                                 # wrangler, @cloudflare/workers-types, @cloudflare/vitest-pool-workers
│   ├── tsconfig.json
│   ├── wrangler.jsonc                               # RoomDO + LobbyDirectoryDO SQLite migrations + vars
│   ├── vitest.config.ts                             # defineWorkersConfig pointing to wrangler.jsonc
│   └── src/
│       ├── env.ts                                   # Worker Env bindings & runtime config helpers
│       ├── index.ts                                 # Worker fetch router + CORS + /rooms, /public/*, /health
│       ├── room-do.ts                               # RoomDO (Hibernation WS, 4-player cap, timers, Pacer Bot, settlement retries)
│       ├── lobby-directory-do.ts                    # LobbyDirectoryDO (SQLite cap 500, Quick Match, public listing)
│       ├── pacer-bot.ts                             # Pure jittered word-cadence Pacer Bot calculator (50|80|110 WPM)
│       └── __tests__/
│           ├── room-do.test.ts                      # Actor tests: private rooms, cap=4, strict finish, grace/DNF, rate limit
│           └── lobby-and-public.test.ts             # Actor tests: Quick Match, cap=500, auto-start, podium, Pacer Bot delist, settlement retry
└── apps/web/
    ├── next.config.ts                               # Allow NEXT_PUBLIC_REALTIME_URL HTTP + WS origins in CSP connect-src
    ├── playwright.config.ts                         # Multi-webServer: apps/realtime (8787) + apps/web (3100)
    ├── e2e/multiplayer.spec.ts                      # 2-tab private room race + solo Pacer Bot + zero CSP errors
    └── src/
        ├── app/
        │   ├── api/
        │   │   ├── realtime/token/route.ts          # POST /api/realtime/token
        │   │   ├── realtime/token/__tests__/token-route.test.ts
        │   │   ├── internal/matches/settle/route.ts # POST /api/internal/matches/settle
        │   │   └── internal/matches/settle/__tests__/settle-route.test.ts
        │   ├── multiplayer/page.tsx                 # Live Multiplayer Lobby (replaces Phase 3 placeholder)
        │   └── room/[code]/page.tsx                 # Live Multiplayer Race Room route
        ├── lib/
        │   ├── csp.ts                               # Pure CSP builder tested by unit tests & imported by next.config.ts
        │   ├── realtime-token-service.ts            # Pure service for POST /api/realtime/token
        │   ├── multiplayer-settlement-service.ts    # Pure service for POST /api/internal/matches/settle
        │   ├── realtime-client.ts                   # Browser REST + WS URL client for apps/realtime
        │   └── __tests__/
        │       ├── csp.test.ts
        │       └── realtime-client.test.ts
        └── components/
            ├── MultiplayerLobby.tsx                 # Quick Play, Public Rooms Browser (5s poll), Create/Join Private Room
            ├── MultiplayerRoom.tsx                  # WS connection manager, Strict Word Lock typing arena, countdown, throttled progress
            ├── RaceTrack.tsx                        # Live rival progress bars + inline cursor helper respecting LayoutConfig
            ├── RoomLobbyPanel.tsx                   # 4-slot roster, host difficulty/Pacer Bot controls, copy code/link, spectator badge
            ├── MultiplayerPodium.tsx                # Placements, WPM/accuracy, personal sparkline, Rematch / 15s public countdown
            └── __tests__/
                ├── MultiplayerLobby.test.tsx
                └── MultiplayerRoom.test.tsx
```

---

### Task 1: Shared Multiplayer Protocol, Constants & HS256 JWT Helpers (`packages/shared`)

**Files:**
- Create: `packages/shared/src/schemas/multiplayer.ts`
- Create: `packages/shared/src/crypto/jwt.ts`
- Modify: `packages/shared/src/index.ts`
- Test: `packages/shared/src/schemas/__tests__/multiplayer.test.ts`
- Test: `packages/shared/src/crypto/__tests__/jwt.test.ts`

**Interfaces:**
- Consumes: `DifficultySchema`, `TelemetrySummarySchema`, `DisplayNameSchema`, `PlanSchema`, `UserRoleSchema`, `signHmacSha256`, `verifyHmacSha256` from `packages/shared`.
- Produces:
  - Constants: `MAX_PLAYERS = 4`, `ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"`, `ROOM_CODE_LENGTH = 6`, `REALTIME_JWT_TTL_SECONDS = 600`, `SETTLEMENT_TIMESTAMP_WINDOW_MS = 60_000`, `WS_RATE_LIMIT_PER_SEC = 10`, `PACER_BOT_SPEEDS = [50, 80, 110] as const`, `WS_CLOSE_CODES = { UNAUTHORIZED: 4001, NOT_FOUND: 4004, ROOM_FULL: 4009, RATE_LIMITED: 4029, ROOM_CLOSED: 4010 } as const`.
  - Functions:
    - `generateRoomCode(randomBytes?: (n: number) => Uint8Array): string`
    - `normalizeRoomCode(input: string): string`
    - `signRealtimeJwt(payload: Omit<RealtimeJwtPayload, "iat" | "exp">, secret: string, options?: { nowSec?: number; ttlSec?: number }): Promise<string>`
    - `verifyRealtimeJwt(token: string, secret: string, options?: { nowSec?: number }): Promise<RealtimeJwtPayload | null>`
    - `signSettlementPayload(rawBody: string, secret: string, timestampMs?: number): Promise<{ timestamp: string; signature: string }>`
    - `verifySettlementSignature(rawBody: string, timestampHeader: string | null, signatureHeader: string | null, secret: string, nowMs?: number): Promise<{ valid: true; timestampMs: number } | { valid: false; reason: "MISSING_HEADERS" | "INVALID_TIMESTAMP" | "EXPIRED_TIMESTAMP" | "INVALID_SIGNATURE" }>`
  - Zod Schemas & Types:
    - `RoomCodeSchema`, `RoomVisibilitySchema` (`"public" | "private"`), `RoomStatusSchema` (`"waiting" | "countdown" | "racing" | "finished" | "closed"`), `PacerBotSpeedSchema` (`z.union([z.literal(50), z.literal(80), z.literal(110)])`), `PlayerRoleInRoomSchema` (`"racer" | "spectator" | "bot"`), `PlayerConnectionStatusSchema` (`"connected" | "reconnecting" | "dnf" | "finished"`).
    - `RealtimeJwtPayloadSchema`, `RealtimeTokenResponseSchema` (`{ token, expiresAt }`).
    - `RoomPlayerStateSchema`, `RoomSnapshotSchema`, `PublicRoomSummarySchema`, `CreateRoomRequestSchema`, `CreateRoomResponseSchema`, `QuickMatchRequestSchema`, `QuickMatchResponseSchema`, `PublicRoomsResponseSchema`.
    - `ClientWsMessageSchema` (discriminated union on `type`: `hello`, `set_difficulty`, `configure_pacer_bot`, `start_match`, `start_pacer_match`, `progress`, `finish`, `rematch`, `ping`).
    - `ServerWsMessageSchema` (discriminated union on `type`: `room_snapshot`, `player_progress`, `countdown`, `race_started`, `player_finished`, `race_finished`, `room_closed`, `error`, `pong`).
    - `InternalSettlementPlayerSchema`, `InternalSettlementRequestSchema`, `InternalSettlementResponseSchema`.

- [ ] **Step 1: Write failing tests for multiplayer schemas and HS256 JWT / settlement signing**

Create `packages/shared/src/schemas/__tests__/multiplayer.test.ts` asserting:
- `MAX_PLAYERS === 4` and `ROOM_CODE_ALPHABET` excludes `0`, `O`, `1`, `I`.
- `generateRoomCode()` always matches `/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/`.
- `normalizeRoomCode(" ab2c3d ")` returns `"AB2C3D"` and `RoomCodeSchema` rejects `"0O1IAB"` and `"ABC"`.
- `ClientWsMessageSchema` accepts valid `hello` (token or guest), `progress`, `finish`, `start_pacer_match`, and rejects unknown `type` or negative `completedWords`.
- `InternalSettlementRequestSchema` validates `matchId`, `roomType: "public" | "private"`, `difficulty`, `humanPlayerCount`, `pacerBotEnabled`, and `results[]` (max 4 items).

Create `packages/shared/src/crypto/__tests__/jwt.test.ts` asserting:
- `signRealtimeJwt` produces a 3-segment `header.payload.signature` HS256 JWT (`alg: "HS256", typ: "JWT"`) and `verifyRealtimeJwt` returns the decoded `RealtimeJwtPayload`.
- `verifyRealtimeJwt` returns `null` for tampered payload, wrong secret, malformed token, `alg: "none"`, or expired `exp` (`nowSec >= exp`).
- `signSettlementPayload` + `verifySettlementSignature` succeeds within `±60_000 ms`, returns `EXPIRED_TIMESTAMP` at `±61_000 ms`, `INVALID_SIGNATURE` on tampered body or missing `sha256=` prefix, and `MISSING_HEADERS` when headers are absent.

- [ ] **Step 2: Run tests to verify they fail**

Run: `corepack pnpm --filter @typing-game/shared test`
Expected: FAIL with module not found for `../multiplayer` and `../jwt`.

- [ ] **Step 3: Implement `packages/shared/src/schemas/multiplayer.ts`, `packages/shared/src/crypto/jwt.ts`, and re-export in `packages/shared/src/index.ts`**

- Implement standard HS256 JWT signing/verification using Web Crypto `SubtleCrypto` (base64url header/payload + constant-time signature check) with zero Node-only APIs so it works identically in Next.js and Cloudflare Workers.
- Implement `signSettlementPayload` / `verifySettlementSignature` delegating to `signHmacSha256` / `verifyHmacSha256` over `${timestamp}.${rawBody}` with `sha256=` prefix and `±60_000 ms` replay window.
- Export all schemas, types, constants, and helpers from `packages/shared/src/index.ts`.

- [ ] **Step 4: Run shared tests and typecheck**

Run: `corepack pnpm --filter @typing-game/shared test; corepack pnpm --filter @typing-game/shared typecheck`
Expected: All shared unit tests PASS and typecheck exits 0.

- [ ] **Step 5: Commit**

```powershell
git add packages/shared/src/schemas/multiplayer.ts packages/shared/src/crypto/jwt.ts packages/shared/src/index.ts packages/shared/src/schemas/__tests__/multiplayer.test.ts packages/shared/src/crypto/__tests__/jwt.test.ts
git commit -m "feat(shared): add 4-player multiplayer schemas, room codes, HS256 JWT, and settlement signing"
```

---

### Task 2: Web Auth Token Bridge (`POST /api/realtime/token`)

**Files:**
- Create: `apps/web/src/lib/realtime-token-service.ts`
- Create: `apps/web/src/app/api/realtime/token/route.ts`
- Test: `apps/web/src/app/api/realtime/token/__tests__/token-route.test.ts`

**Interfaces:**
- Consumes: `signRealtimeJwt`, `REALTIME_JWT_TTL_SECONDS`, `RealtimeTokenResponse` from `@typing-game/shared`; `getServerSession`, `AuthenticatedUser` from `apps/web/src/lib/session.ts`.
- Produces:
  - `getRealtimeJwtSecret(env?: Readonly<Record<string, string | undefined>>): string | null`
  - `handleRealtimeTokenRequest(deps: { session: AuthenticatedUser | null; jwtSecret: string | null | undefined; nowSec?: number }): Promise<{ status: 200; body: RealtimeTokenResponse } | { status: 401 | 503; body: { error: string } }>`
  - `POST /api/realtime/token` returning `200 { token, expiresAt }` with `Cache-Control: no-store`.

- [ ] **Step 1: Write failing tests for `/api/realtime/token` service**

Create `apps/web/src/app/api/realtime/token/__tests__/token-route.test.ts` asserting:
- Unauthenticated caller (`session: null`) returns `401 { error: "UNAUTHORIZED" }`.
- Missing `REALTIME_JWT_SECRET` returns `503 { error: "REALTIME_AUTH_NOT_CONFIGURED" }`.
- Authenticated user returns `200 { token, expiresAt }`, and `verifyRealtimeJwt(token, secret)` yields `{ sub: user.id, name: user.displayName, isGuest: false, plan: user.plan, role: user.role }` with 600s TTL.

- [ ] **Step 2: Run test to verify it fails**

Run: `corepack pnpm --filter @typing-game/web test src/app/api/realtime/token/__tests__/token-route.test.ts`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `realtime-token-service.ts` and `app/api/realtime/token/route.ts`**

- Follow the exact pure-service + thin-route pattern from `singleplayer-service.ts` and `api/singleplayer/start/route.ts`.
- Include `Cache-Control: no-store` on responses so tokens are never cached.

- [ ] **Step 4: Run tests and typecheck**

Run: `corepack pnpm --filter @typing-game/web test src/app/api/realtime/token/__tests__/token-route.test.ts; corepack pnpm --filter @typing-game/web typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/realtime-token-service.ts apps/web/src/app/api/realtime/token/route.ts apps/web/src/app/api/realtime/token/__tests__/token-route.test.ts
git commit -m "feat(web): add POST /api/realtime/token HS256 JWT bridge"
```

---

### Task 3: Internal Multiplayer Settlement Endpoint (`POST /api/internal/matches/settle`)

**Files:**
- Create: `apps/web/src/lib/multiplayer-settlement-service.ts`
- Create: `apps/web/src/app/api/internal/matches/settle/route.ts`
- Test: `apps/web/src/app/api/internal/matches/settle/__tests__/settle-route.test.ts`

**Interfaces:**
- Consumes: `InternalSettlementRequestSchema`, `InternalSettlementResponse`, `verifySettlementSignature`, `MAX_PLAUSIBLE_WPM_TENTHS` from `@typing-game/shared`; `settleMatchResult` from `apps/web/src/db/settlement.ts`; `getDb`, `hasDatabaseUrl` from `apps/web/src/db/index.ts`.
- Produces:
  - `getInternalSettlementSecret(env?: Readonly<Record<string, string | undefined>>): string | null`
  - `handleMultiplayerSettlement(input: { rawBody: string; timestampHeader: string | null; signatureHeader: string | null }, deps: { db: AppDatabase | null; settlementSecret: string | null | undefined; nowMs?: number }): Promise<{ status: 200; body: InternalSettlementResponse } | { status: 400 | 401 | 503; body: { error: string } }>`
  - `POST /api/internal/matches/settle` reading raw request text via `await request.text()` before verifying HMAC (never re-serializing JSON before HMAC check).

- [ ] **Step 1: Write failing PGlite integration tests for multiplayer settlement**

Create `apps/web/src/app/api/internal/matches/settle/__tests__/settle-route.test.ts` (using `@electric-sql/pglite` like `src/db/__tests__/settlement.test.ts`) asserting:
- Missing/invalid HMAC signature or timestamp outside `±60_000 ms` returns `401` and writes zero DB rows *(Review Focus #4)*.
- Valid signed **public** 2-human match settles authenticated players with `id = "${matchId}:${userId}"`: placement `1` increments `user_stats.multiplayerWins` by 1 and upserts `leaderboard_entries` (`mode = "multiplayer"`); placement `2` upserts PB without incrementing `multiplayerWins`.
- Valid signed **private** 2-human match (even with 1 guest + 1 signed-in user, `humanPlayerCount: 2`, `pacerBotEnabled: false`) upserts `leaderboard_entries` (`isRanked: true`) and does **not** increment `multiplayerWins`.
- Unranked solo Pacer Bot match (`pacerBotEnabled: true`) records to `recent_matches` (`isRanked: false`) and increments `gamesPlayed`, while **skipping** `leaderboard_entries` and `multiplayerWins`.
- Implausible score (`wpmTenths > 2600`) sets `flagged: true`, `flagReason: "IMPLAUSIBLE_WPM"`, `isRanked: false`, and skips `leaderboard_entries`.
- Duplicate retry of the exact same `matchId` returns `200` with `alreadySettled: true` per user without double-incrementing `gamesPlayed` or `multiplayerWins`.
- Unknown/deleted `userId` in a batch is skipped cleanly without aborting settlement of other valid users in the same match.

- [ ] **Step 2: Run test to verify it fails**

Run: `corepack pnpm --filter @typing-game/web test src/app/api/internal/matches/settle/__tests__/settle-route.test.ts`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `multiplayer-settlement-service.ts` and `app/api/internal/matches/settle/route.ts`**

- Verify raw body HMAC & timestamp first, then parse JSON and validate with `InternalSettlementRequestSchema`.
- Recompute `flagged = entry.wpmTenths > MAX_PLAUSIBLE_WPM_TENTHS` and `isRanked = payload.humanPlayerCount >= 2 && !payload.pacerBotEnabled && !flagged` authoritatively on the web server (never trusting a client/caller `isRanked` flag).
- Verify each `userId` exists in `users` before calling `settleMatchResult` with `matchId: "${payload.matchId}:${entry.userId}"`, `mode: "multiplayer"`, `roomType: payload.roomType`.

- [ ] **Step 4: Run tests and typecheck**

Run: `corepack pnpm --filter @typing-game/web test src/app/api/internal/matches/settle/__tests__/settle-route.test.ts; corepack pnpm --filter @typing-game/web typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/multiplayer-settlement-service.ts apps/web/src/app/api/internal/matches/settle/route.ts apps/web/src/app/api/internal/matches/settle/__tests__/settle-route.test.ts
git commit -m "feat(web): add HMAC-verified POST /api/internal/matches/settle endpoint"
```

---

### Task 4: CSP WebSocket Origin Allowance & Realtime Client SDK (`apps/web`)

**Files:**
- Create: `apps/web/src/lib/csp.ts`
- Modify: `apps/web/next.config.ts:1-44`
- Create: `apps/web/src/lib/realtime-client.ts`
- Test: `apps/web/src/lib/__tests__/csp.test.ts`
- Test: `apps/web/src/lib/__tests__/realtime-client.test.ts`

**Interfaces:**
- Consumes: `CreateRoomResponseSchema`, `QuickMatchResponseSchema`, `PublicRoomsResponseSchema`, `RealtimeTokenResponseSchema`, `normalizeRoomCode` from `@typing-game/shared`.
- Produces:
  - `buildContentSecurityPolicy(options: { isProd: boolean; realtimeUrl?: string | null }): string`
  - `getRealtimeBaseUrl(envUrl?: string | null): string | null`
  - `buildRoomWebSocketUrl(baseUrl: string, roomCode: string): string`
  - `createPrivateRoom(baseUrl: string, difficulty: Difficulty): Promise<CreateRoomResponse>`
  - `requestQuickMatch(baseUrl: string, difficulty: Difficulty): Promise<QuickMatchResponse>`
  - `listPublicRooms(baseUrl: string): Promise<PublicRoomsResponse>`
  - `fetchRealtimeAuthToken(): Promise<RealtimeTokenResponse | null>`

- [ ] **Step 1: Write failing tests for CSP builder and realtime client SDK**

Create `apps/web/src/lib/__tests__/csp.test.ts` asserting *(Review Focus #1)*:
- Production with `realtimeUrl: "https://realtime.typingarena.dev"` includes `connect-src 'self' https://realtime.typingarena.dev wss://realtime.typingarena.dev` and keeps `script-src 'self' 'unsafe-inline'` (no `'unsafe-eval'`).
- Production with no `realtimeUrl` stays strictly `connect-src 'self'`.
- Non-production defaults to allowing `http://127.0.0.1:8787 ws://127.0.0.1:8787 http://localhost:8787 ws://localhost:8787` alongside any configured `realtimeUrl`.
- Invalid/malformed `realtimeUrl` (e.g. `"javascript:alert(1)"` or `"foo; script-src *"`) is safely ignored and never injected into CSP directives.

Create `apps/web/src/lib/__tests__/realtime-client.test.ts` asserting:
- `buildRoomWebSocketUrl("https://rt.example.com/", "ab2c3d")` returns `"wss://rt.example.com/rooms/AB2C3D/ws"`.
- `buildRoomWebSocketUrl("http://127.0.0.1:8787", "ab2c3d")` returns `"ws://127.0.0.1:8787/rooms/AB2C3D/ws"`.
- `createPrivateRoom`, `requestQuickMatch`, and `listPublicRooms` validate responses with Zod schemas and throw structured errors on non-2xx responses.

- [ ] **Step 2: Run tests to verify they fail**

Run: `corepack pnpm --filter @typing-game/web test src/lib/__tests__/csp.test.ts src/lib/__tests__/realtime-client.test.ts`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `csp.ts`, update `next.config.ts`, and implement `realtime-client.ts`**

- In `csp.ts`, parse `realtimeUrl` with `new URL(...)`, allow only `http:` / `https:` protocols, derive matching `ws:` / `wss:` origin, deduplicate, and assemble the CSP string.
- Update `apps/web/next.config.ts` to call `buildContentSecurityPolicy({ isProd, realtimeUrl: process.env.NEXT_PUBLIC_REALTIME_URL })`.
- In `realtime-client.ts`, resolve `NEXT_PUBLIC_REALTIME_URL` (defaulting to `http://127.0.0.1:8787` only in `NODE_ENV !== "production"` so prod without the env var gracefully shows an offline notice rather than attempting localhost).

- [ ] **Step 4: Run tests and typecheck**

Run: `corepack pnpm --filter @typing-game/web test src/lib/__tests__/csp.test.ts src/lib/__tests__/realtime-client.test.ts; corepack pnpm --filter @typing-game/web typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/csp.ts apps/web/next.config.ts apps/web/src/lib/realtime-client.ts apps/web/src/lib/__tests__/csp.test.ts apps/web/src/lib/__tests__/realtime-client.test.ts
git commit -m "feat(web): allow realtime origins in CSP and add typed realtime client SDK"
```

---

### Task 5: Scaffold `apps/realtime` & Core `RoomDO` State Machine

**Files:**
- Create: `apps/realtime/package.json`
- Create: `apps/realtime/tsconfig.json`
- Create: `apps/realtime/wrangler.jsonc`
- Create: `apps/realtime/vitest.config.ts`
- Create: `apps/realtime/src/env.ts`
- Create: `apps/realtime/src/index.ts`
- Create: `apps/realtime/src/room-do.ts`
- Test: `apps/realtime/src/__tests__/room-do.test.ts`

**Interfaces:**
- Consumes: `MAX_PLAYERS`, `generatePrompt`, `calculateMetrics`, `generateRoomCode`, `normalizeRoomCode`, `verifyRealtimeJwt`, `ClientWsMessageSchema`, `ServerWsMessage`, `RoomSnapshot`, `WS_CLOSE_CODES`, `WS_RATE_LIMIT_PER_SEC` from `@typing-game/shared`.
- Produces:
  - Worker HTTP routes in `apps/realtime/src/index.ts`:
    - `GET /health` -> `200 { ok: true }`
    - `POST /rooms` (private room creation) -> `201 { roomCode, inviteUrl: "/room/<CODE>", visibility: "private", difficulty }`
    - `GET /rooms/:code/ws` -> upgrades to WebSocket handled by `env.ROOMS.get(idFromName(code))`
    - CORS middleware honoring `REALTIME_ALLOWED_ORIGINS` (defaulting to `*` in local dev, explicit allowlist when set).
  - `RoomDO extends DurableObject<RealtimeEnv>` (SQLite-backed, WebSocket Hibernation API `ctx.acceptWebSocket`, `webSocketMessage`, `webSocketClose`, `alarm`):
    - Internal init RPC/fetch (`POST /internal/init`) to initialize room metadata (`roomCode`, `visibility`, `difficulty`, `createdAt`).
    - First-message `hello` authentication: verifies HS256 JWT (authenticated user) or guest `{ guestId, displayName }`; rejects tampered/expired JWTs with `{ type: "error", code: "UNAUTHORIZED" }` + close `4001`; rejects uninitialized rooms with `ROOM_NOT_FOUND` (`4004`).
    - Capacity enforcement (`MAX_PLAYERS = 4`): 5th client receives `{ type: "error", code: "ROOM_FULL" }` + close `4009`; `< 4` joining during `countdown`/`racing` become `spectator` and auto-promote to `racer` on Rematch.
    - Private room controls: host sets `difficulty`, triggers `start_match` (`waiting -> countdown (3s) -> racing`), and triggers `rematch` (`finished -> waiting`). If host disconnects/leaves in `waiting`/`finished`, host transfers to earliest-joined remaining human player.
    - Rate limiting: per-socket sliding 1-second window max `10` messages (`WS_RATE_LIMIT_PER_SEC`); exceeding closes socket with `RATE_LIMITED` (`4029`).
    - Server-authoritative `finish`: validates player is an active `racer`, race is `racing`, `correctChars === prompt.text.length`, computes `durationMs = Math.max(500, now - raceStartedAt)` and metrics via `calculateMetrics(...)`, assigns placement in arrival order, and finishes match when all connected/reconnecting racers are done or DNF.
    - Disconnect grace window (`10_000 ms`): disconnecting mid-race marks player `reconnecting` and schedules DO alarm; reconnecting with same `playerId` restores state; expiry marks `dnf` and checks if match can finish.
    - Max race timeout (`180_000 ms`) marks remaining unfinished racers `dnf` and transitions to `finished`.
    - Idle cleanup alarm (`300_000 ms`) when empty or idle `finished` clears DO storage (`ctx.storage.deleteAll()`).

- [ ] **Step 1: Scaffold `apps/realtime` config files and install dependencies**

- Create `apps/realtime/package.json` (`name: "@typing-game/realtime"`, scripts `dev`, `build` -> `tsc --noEmit`, `typecheck`, `test` -> `vitest run`, `deploy` -> `wrangler deploy`), `tsconfig.json` (extending `../../tsconfig.base.json`), `wrangler.jsonc` (with `new_sqlite_classes: ["RoomDO", "LobbyDirectoryDO"]` migration `v1`), and `vitest.config.ts` using `@cloudflare/vitest-pool-workers`.
- Run `corepack pnpm install` at repo root to link workspace packages and verify `@cloudflare/vitest-pool-workers` resolves cleanly.

- [ ] **Step 2: Write failing Durable Object actor tests in `apps/realtime/src/__tests__/room-do.test.ts`**

Cover all core `RoomDO` invariants (injecting configurable short timers via env vars in test bindings like `COUNTDOWN_MS`, `DISCONNECT_GRACE_MS`, `MAX_RACE_MS`, `IDLE_CLEANUP_MS` with production defaults `3000`, `10000`, `180000`, `300000` so tests run fast and deterministically):
- Private room creation returns valid 6-char code and rejects uninitialized room codes with `ROOM_NOT_FOUND` (`4004`).
- Authenticated HS256 JWT `hello` succeeds; expired/tampered JWT fails with `UNAUTHORIZED` (`4001`) *(Review Focus #4)*.
- **4-player cap:** 4 clients join cleanly; 5th client receives `{ type: "error", code: "ROOM_FULL" }` and close code `4009` *(Review Focus #5)*.
- **Late joiner spectator:** Client joining during `countdown` or `racing` with `< 4` players enters as `spectator`, its `progress`/`finish` messages are ignored, and on host `rematch` it is promoted to `racer` *(Review Focus #5)*.
- **Host transfer:** Host leaves private room -> host authority transfers to earliest-joined remaining human.
- **Strict Word Lock finish & server clock:** Client claiming `correctChars < prompt.text.length` is rejected; valid finish computes WPM from server `raceStartedAt` and orders placements deterministically *(Review Focus #4)*.
- **Rate limit:** Sending 11 messages within 1 second closes socket with `RATE_LIMITED` (`4029`) *(Review Focus #4)*.
- **Disconnect grace + reconnect + DNF:** Mid-race disconnect sets status `reconnecting`; reconnecting within grace window restores `connected`; letting grace alarm fire marks `dnf` and completes race for remaining finisher *(Review Focus #3)*.
- **Idle cleanup alarm:** Empty room's alarm clears storage.

- [ ] **Step 3: Run tests to verify they fail**

Run: `corepack pnpm --filter @typing-game/realtime test`
Expected: FAIL because `src/index.ts` and `src/room-do.ts` do not exist yet.

- [ ] **Step 4: Implement `env.ts`, `room-do.ts`, and `index.ts`**

- Store durable room state in `ctx.storage` (SQLite-backed KV) and per-socket metadata via `ws.serializeAttachment(...)` so state survives WebSocket hibernation seamlessly.
- Use a single multiplexed `alarm()` scheduler inspecting next due timestamp across `countdownEndsAt`, `raceDeadlineAt`, `pacerNextTickAt`, `reconnectDeadlines`, `podiumEndsAt`, `idleCleanupAt`, and `pendingSettlementRetryAt`.
- Stub `LobbyDirectoryDO` export in `src/index.ts` (completed in Task 6) so `wrangler.jsonc` bindings load cleanly during Task 5 tests.

- [ ] **Step 5: Run realtime tests and typecheck**

Run: `corepack pnpm --filter @typing-game/realtime test; corepack pnpm --filter @typing-game/realtime typecheck`
Expected: All `room-do.test.ts` actor tests PASS and typecheck exits 0.

- [ ] **Step 6: Commit**

```powershell
git add apps/realtime pnpm-lock.yaml
git commit -m "feat(realtime): scaffold Cloudflare Worker and RoomDO 4-player state machine"
```

---

### Task 6: `LobbyDirectoryDO`, Public Matchmaking, Pacer Bot & Settlement Retries (`apps/realtime`)

**Files:**
- Create: `apps/realtime/src/lobby-directory-do.ts`
- Create: `apps/realtime/src/pacer-bot.ts`
- Modify: `apps/realtime/src/room-do.ts`
- Modify: `apps/realtime/src/index.ts`
- Test: `apps/realtime/src/__tests__/lobby-and-public.test.ts`

**Interfaces:**
- Consumes: `MAX_PLAYERS`, `PACER_BOT_SPEEDS`, `signSettlementPayload`, `PublicRoomSummary`, `InternalSettlementRequest` from `@typing-game/shared`.
- Produces:
  - Worker HTTP routes in `apps/realtime/src/index.ts`:
    - `POST /public/quick-match` (`{ difficulty }`) -> returns oldest `waiting` public room for that difficulty with `< 4` players, or allocates + initializes + registers a new public room.
    - `GET /public/rooms` -> returns `{ rooms: PublicRoomSummary[] }` (sorted oldest first, open `waiting` public rooms).
  - `LobbyDirectoryDO extends DurableObject<RealtimeEnv>`:
    - SQLite table `public_rooms (room_code TEXT PRIMARY KEY, difficulty TEXT, player_count INTEGER, max_players INTEGER, status TEXT, created_at INTEGER, updated_at INTEGER)` capped at **500** entries (`MAX_PUBLIC_ROOMS = 500`, rejecting or evicting stale entries beyond 500).
    - Endpoints/RPC: `quickMatch(difficulty)`, `listRooms()`, `upsertRoom(entry)`, `removeRoom(roomCode)`.
  - `pacer-bot.ts`: `computePacerBotProgress(params: { seed: number; targetWpm: 50 | 80 | 110; totalWords: number; elapsedMs: number }): { completedWords: number; charIndex: number; finished: boolean; currentWpmTenths: number }` — deterministic seeded per-word jittered cadence so the bot looks realistic and tests are reproducible.
  - `RoomDO` additions:
    - Public auto-start timer: `10_000 ms` at `>= 2` humans, immediately accelerates to `3_000 ms` when reaching `4/4`, cancels back to `waiting` if `< 2` humans.
    - Public post-match podium timer: `15_000 ms`; on expiry, `>= 2` humans -> reset `finished -> waiting`, promote spectators, re-register in `LobbyDirectoryDO`; `<= 1` human -> close room (`room_closed` message), deregister from `LobbyDirectoryDO`, clear storage.
    - Pacer Bot (`configure_pacer_bot` in private rooms; `start_pacer_match` in public/private rooms): when triggered in a **public** room, synchronously calls `LobbyDirectoryDO` `removeRoom(roomCode)` BEFORE flipping to `countdown` + `pacerBotEnabled = true` (`visibility` locked as isolated unranked session).
    - Settlement dispatch: on race finish with `>= 1` authenticated finisher, builds `InternalSettlementRequest`, signs with `signSettlementPayload(rawBody, env.INTERNAL_SETTLEMENT_SECRET)`, POSTs to `${env.WEB_APP_URL}/api/internal/matches/settle`; on network error or `>= 500` response, persists pending payload in DO storage and retries up to **3 times** via alarm with exponential backoff (`1s`, `2s`, `4s`).

- [ ] **Step 1: Write failing tests in `apps/realtime/src/__tests__/lobby-and-public.test.ts`**

Assert:
- **Quick Match & directory:** First `POST /public/quick-match` creates a public room; second returns the same room; 5th (when 4 players joined) allocates a fresh public room; `GET /public/rooms` lists open `waiting` rooms with `playerCount / 4`.
- **Directory cap (500):** Registering beyond 500 open public rooms enforces the 500-room cap without unbounded growth.
- **Public auto-start:** 2 humans trigger 10s countdown; 4th human accelerates countdown to 3s; dropping back to 1 human cancels auto-start back to `waiting`.
- **Public podium lifecycle:** After finish, 15s podium timer resets to `waiting` + promotes spectators + re-registers when `>= 2` humans remain; when `<= 1` human remains, sends `room_closed` and deregisters from `LobbyDirectoryDO`.
- **Pacer Bot public delisting:** Solo user in a public room sends `start_pacer_match` (`targetWpm: 80`) -> room is **immediately delisted** from `GET /public/rooms`, subsequent `POST /public/quick-match` creates a different room instead of routing a human into the bot match, and bot progresses with jittered cadence to finish *(Review Focus #2)*.
- **Signed settlement + retry:** Mock `fetch` returning `503` on attempts 1 & 2 and `200` on attempt 3 -> verify valid `X-Timestamp` & `X-Signature: sha256=...` headers, verify alarm retries complete settlement on attempt 3, and verify guest-only matches skip settlement HTTP calls entirely *(Review Focus #3)*.

- [ ] **Step 2: Run tests to verify they fail**

Run: `corepack pnpm --filter @typing-game/realtime test src/__tests__/lobby-and-public.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `pacer-bot.ts`, `lobby-directory-do.ts`, and wire into `room-do.ts` & `index.ts`**

- Keep SQLite DDL idempotent (`CREATE TABLE IF NOT EXISTS public_rooms ...`) in `LobbyDirectoryDO` constructor via `ctx.blockConcurrencyWhile`.
- Ensure `RoomDO` awaits `LobbyDirectoryDO` deregistration before transitioning a public room into Pacer Bot mode (Review Focus #2).

- [ ] **Step 4: Run all realtime tests and typecheck**

Run: `corepack pnpm --filter @typing-game/realtime test; corepack pnpm --filter @typing-game/realtime typecheck`
Expected: All `apps/realtime` tests PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/realtime/src
git commit -m "feat(realtime): add LobbyDirectoryDO, public matchmaking, Pacer Bot, and settlement retries"
```

---

### Task 7: Multiplayer Lobby Page (`/multiplayer`)

**Files:**
- Create: `apps/web/src/components/MultiplayerLobby.tsx`
- Modify: `apps/web/src/app/multiplayer/page.tsx`
- Test: `apps/web/src/components/__tests__/MultiplayerLobby.test.tsx`

**Interfaces:**
- Consumes: `getRealtimeBaseUrl`, `createPrivateRoom`, `requestQuickMatch`, `listPublicRooms` from `apps/web/src/lib/realtime-client.ts`; `normalizeRoomCode`, `RoomCodeSchema`, `MAX_PLAYERS` from `@typing-game/shared`.
- Produces: Live `/multiplayer` page with:
  - Difficulty selector (`Easy` / `Medium` / `Hard`).
  - **Quick Play** button -> calls `requestQuickMatch` and routes to `/room/[code]`.
  - **Create Private Room** button -> calls `createPrivateRoom` and routes to `/room/[code]`.
  - **Join by Room Code** form -> normalizes 6-char input, validates against `RoomCodeSchema` (friendly inline error for ambiguous/invalid chars), and routes to `/room/[code]`.
  - **Public Rooms Browser** -> fetches `listPublicRooms` immediately and polls every `5_000 ms` while mounted; renders `roomCode`, `difficulty`, `playerCount / 4`, `status`, and a `Join` link/button; clean empty state encouraging Quick Play or solo Pacer Bot demo; graceful offline notice when `realtimeBaseUrl` is unreachable or unconfigured (no uncaught errors).

- [ ] **Step 1: Write failing component tests in `apps/web/src/components/__tests__/MultiplayerLobby.test.tsx`**

Assert:
- Renders Quick Play, Create Private Room, Join by Room Code, and Public Rooms list showing `playerCount / 4`.
- Clicking Quick Play calls `POST /public/quick-match` with selected difficulty and navigates to `/room/<CODE>`.
- Clicking Create Private Room calls `POST /rooms` and navigates to `/room/<CODE>`.
- Entering invalid room code `"0O1I"` displays validation error without navigating; valid `"ab2c3d"` navigates to `/room/AB2C3D`.
- Polling fetches `/public/rooms` every 5 seconds and handles network failure gracefully without crashing.

- [ ] **Step 2: Run test to verify it fails**

Run: `corepack pnpm --filter @typing-game/web test src/components/__tests__/MultiplayerLobby.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `MultiplayerLobby.tsx` and replace `apps/web/src/app/multiplayer/page.tsx`**

- Match the clean obsidian/themed token aesthetic (`var(--surface)`, `var(--border)`, `var(--accent)`) used across `LeaderboardView` and `TypingArena` (no cartoon cars or TypeRacer clone clutter).

- [ ] **Step 4: Run tests and typecheck**

Run: `corepack pnpm --filter @typing-game/web test src/components/__tests__/MultiplayerLobby.test.tsx; corepack pnpm --filter @typing-game/web typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/components/MultiplayerLobby.tsx apps/web/src/app/multiplayer/page.tsx apps/web/src/components/__tests__/MultiplayerLobby.test.tsx
git commit -m "feat(web): build live /multiplayer lobby with Quick Play, public browser, and private rooms"
```

---

### Task 8: Live Multiplayer Race Room (`/room/[code]`)

**Files:**
- Create: `apps/web/src/app/room/[code]/page.tsx`
- Create: `apps/web/src/components/RaceTrack.tsx`
- Create: `apps/web/src/components/RoomLobbyPanel.tsx`
- Create: `apps/web/src/components/MultiplayerPodium.tsx`
- Create: `apps/web/src/components/MultiplayerRoom.tsx`
- Test: `apps/web/src/components/__tests__/MultiplayerRoom.test.tsx`

**Interfaces:**
- Consumes:
  - `@typing-game/shared`: `createTypingState(text, "strict_word_lock")`, `applyKeystroke`, `buildCompletedSprint`, `generatePrompt`, `recordPasteBlocked`, `ServerWsMessageSchema`, `ClientWsMessage`, `RoomSnapshot`, `MAX_PLAYERS`, `PACER_BOT_SPEEDS`.
  - `apps/web/src/components/PreferencesProvider.tsx`: `usePreferences()` (`visual`, `activeLayout`, `guestIdentity`).
  - `apps/web/src/lib/auth-client.ts`: `useAuthSession()`.
  - `apps/web/src/lib/realtime-client.ts`: `getRealtimeBaseUrl`, `buildRoomWebSocketUrl`, `fetchRealtimeAuthToken`.
  - `apps/web/src/components/LiveHud.tsx`, `WpmSparkline.tsx`, `apps/web/src/lib/sound.ts`.
- Produces:
  - `RaceTrack`: renders up to 4 racers with smoothly interpolated CSS progress bars (`transition-all duration-200 ease-out`), live WPM, `Reconnecting...` / `DNF` / `Bot` / `You` badges, positioned according to `activeLayout.raceTrackPosition` (`top` | `right` | `inline-only` | `hidden`) and `activeLayout.rivalDisplay` (`bars` | `inline-cursors` | `both`).
  - `RoomLobbyPanel`: displays room code + Copy Invite Link button, 4-slot player roster (`N / 4`), private host controls (difficulty selector, optional Pacer Bot toggle + speed `50 | 80 | 110 WPM`, **Start Match** button), public room auto-start countdown + **"Race vs. Pacer Bot"** solo demo button, and spectator notice for late joiners.
  - `MultiplayerPodium`: placement table (1st–4th, WPM, Accuracy, status), personal post-match `WpmSparkline`, host **Rematch** button (private) or **15s podium countdown + Leave / Find New Match** (public), plus guest sign-in CTA for Global Leaderboard.
  - `MultiplayerRoom`: manages WebSocket lifecycle (`hello` with JWT for signed-in users or `guestId`/`displayName` for guests), automatic reconnect attempt on transient drops, Strict Word Lock typing input (blocking `Space` on typo, blocking `paste`/`drop`), throttled `progress` sender (at most once per completed word or every `250 ms`), `finish` submission on completion, and structured error views for `ROOM_FULL`, `ROOM_NOT_FOUND`, and `ROOM_CLOSED`.

- [ ] **Step 1: Write failing component tests in `apps/web/src/components/__tests__/MultiplayerRoom.test.tsx`**

Using a lightweight mock WebSocket class in Vitest/JSDOM, assert:
- Guest connects and sends `{ type: "hello", guestId, displayName }`; renders 4-slot lobby with copyable room code and host controls.
- Receiving `countdown` renders `3 / 2 / 1` overlay; receiving `race_started` unlocks Strict Word Lock typing input.
- Typing a typo and pressing `Space` is **blocked** (Strict Word Lock), fixing with `Backspace` and typing the word sends a throttled `progress` message; completing the prompt sends `finish`.
- Receiving `error` with `code: "ROOM_FULL"` displays a clear *"This room is full (4/4)"* state with a link back to `/multiplayer`.
- Receiving `race_finished` renders `MultiplayerPodium` with placements, WPM, and Rematch (private) or Find New Match (public).
- Layout preference `raceTrackPosition: "right"` / `rivalDisplay: "inline-cursors"` updates race track and inline rival cursors accordingly.

- [ ] **Step 2: Run test to verify it fails**

Run: `corepack pnpm --filter @typing-game/web test src/components/__tests__/MultiplayerRoom.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `RaceTrack.tsx`, `RoomLobbyPanel.tsx`, `MultiplayerPodium.tsx`, `MultiplayerRoom.tsx`, and `app/room/[code]/page.tsx`**

- Reuse `LiveHud`, `WpmSparkline`, `playKeyClick`, and the exact `data-word-index` / `data-word-state` / `data-char-state` DOM structure from `TypingArena` so Playwright tests and keyboard UX stay consistent.
- Ensure inline rival cursors render non-intrusively as colored top markers on rival words when `rivalDisplay` is `"inline-cursors"` or `"both"`.

- [ ] **Step 4: Run web tests and typecheck**

Run: `corepack pnpm --filter @typing-game/web test; corepack pnpm --filter @typing-game/web typecheck`
Expected: All web unit/component/integration tests PASS and typecheck exits 0.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/app/room apps/web/src/components/RaceTrack.tsx apps/web/src/components/RoomLobbyPanel.tsx apps/web/src/components/MultiplayerPodium.tsx apps/web/src/components/MultiplayerRoom.tsx apps/web/src/components/__tests__/MultiplayerRoom.test.tsx
git commit -m "feat(web): add live /room/[code] 4-player Strict Word Lock race UI"
```

---

### Task 9: Two-Tab Playwright Multiplayer E2E, Local Dev Scripts & CI Integration

**Files:**
- Modify: `package.json`
- Modify: `.env.example`
- Modify: `apps/web/playwright.config.ts`
- Create: `apps/web/e2e/multiplayer.spec.ts`
- Modify: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: `apps/realtime` (`wrangler dev --local --port 8787`), `apps/web` (`next start -p 3100` with `NEXT_PUBLIC_REALTIME_URL=http://127.0.0.1:8787`).
- Produces:
  - Root `package.json` script `dev:realtime` (`corepack pnpm --filter @typing-game/realtime dev`) and `build` running across all packages cleanly.
  - `.env.example` documenting `NEXT_PUBLIC_REALTIME_URL=http://127.0.0.1:8787` and `REALTIME_ALLOWED_ORIGINS=http://localhost:3000`.
  - `apps/web/playwright.config.ts` starting both `apps/realtime` (port `8787`, `/health` ready check) and `apps/web` (port `3100`, with `NEXT_PUBLIC_REALTIME_URL=http://127.0.0.1:8787` and `NEXT_PUBLIC_REALTIME_URL` passed during build in CI too!).
  - `apps/web/e2e/multiplayer.spec.ts` with 2 E2E scenarios:
    1. **Two-context Private Room Race:** Context A visits `/multiplayer`, creates a private Easy room, extracts the 6-char room code; Context B visits `/multiplayer`, joins via the room code, both see `2 / 4` players; Host clicks **Start Match**, waits through 3s countdown, verifies Strict Word Lock blocks Space on a deliberate typo, corrects and types the full prompt to finish in both contexts; verifies Podium placements (`#1` and `#2`), zero uncaught `pageerror`s, and zero CSP violations *(Review Focus #1)*.
    2. **Solo Pacer Bot Demo:** Single browser context enters a public room via Quick Play, clicks **"Race vs. Pacer Bot"**, verifies live rival bot progress moves during the sprint, finishes the sprint, and reaches the podium cleanly with zero console/CSP errors.
  - `.github/workflows/ci.yml`: passes `NEXT_PUBLIC_REALTIME_URL=http://127.0.0.1:8787` during `pnpm build` (or runtime CSP env) so production-built Playwright E2E connects cleanly to the local Wrangler worker, and runs `pnpm test`, `pnpm typecheck`, `pnpm build`, and `pnpm test:e2e` across all 3 workspaces (`shared`, `web`, `realtime`).

- [ ] **Step 1: Update `package.json`, `.env.example`, `apps/web/playwright.config.ts`, and `.github/workflows/ci.yml`**

- Remember Next.js inlines `NEXT_PUBLIC_*` env vars at `next build` time! Ensure both local Playwright test documentation and `.github/workflows/ci.yml` set `NEXT_PUBLIC_REALTIME_URL=http://127.0.0.1:8787` when building for E2E (or read `NEXT_PUBLIC_REALTIME_URL` cleanly with a runtime fallback for `127.0.0.1` only when explicitly enabled via `NEXT_PUBLIC_REALTIME_URL`).

- [ ] **Step 2: Write `apps/web/e2e/multiplayer.spec.ts`**

- Track `pageerror` and CSP console violations across both browser contexts (matching `smoke.spec.ts` test #7).
- Read the rendered prompt words directly from `[data-word-index]` elements and type them with `page.keyboard.type(...)` so the test exercises the real keyboard input, Strict Word Lock, WebSocket progress sync, and Durable Object finish flow end-to-end.

- [ ] **Step 3: Run full verification suite across all 3 workspaces**

Run:
```powershell
corepack pnpm test
corepack pnpm typecheck
$env:NEXT_PUBLIC_REALTIME_URL = "http://127.0.0.1:8787"; corepack pnpm build
corepack pnpm test:e2e
```
Expected:
- `packages/shared`, `apps/web`, and `apps/realtime` Vitest suites all PASS.
- `corepack pnpm typecheck` exits 0 across all packages.
- `corepack pnpm build` succeeds with zero warnings/errors.
- Playwright runs both `smoke.spec.ts` (7 tests) and `multiplayer.spec.ts` (2 tests) with all 9 tests PASS and zero CSP errors.

- [ ] **Step 4: Commit**

```powershell
git add package.json .env.example apps/web/playwright.config.ts apps/web/e2e/multiplayer.spec.ts .github/workflows/ci.yml
git commit -m "test(e2e,ci): add 2-tab multiplayer Playwright E2E and CI integration"
```

---

## Self-Review Notes (Checked Against Spec)

1. **Spec coverage:** Every Phase 3 requirement in `docs/superpowers/specs/2026-12-04-typing-game-design.md` is mapped to a task: `RoomDO` Hibernation WS (Task 5), `LobbyDirectoryDO` + Quick Match + 500 cap + public auto-start/podium + Pacer Bot public delisting + settlement retries (Task 6), `/api/realtime/token` (Task 2), `/api/internal/matches/settle` (Task 3), `/multiplayer` (Task 7), `/room/[code]` with `LayoutConfig` race track & inline cursors (Task 8), Durable Object tests + 2-tab Playwright E2E + CI (Tasks 5, 6, 9).
2. **User override applied everywhere:** `MAX_PLAYERS = 4`, `4/4` auto-start acceleration, `playerCount / 4` lobby display, and 5th-player `ROOM_FULL` test are consistent across spec and all tasks.
3. **Cloudflare deployment deferred cleanly:** `wrangler.jsonc` and `deploy` script are ready in `apps/realtime`, while live `wrangler deploy` waits until the user verifies on `testing` and connects their Cloudflare account.
