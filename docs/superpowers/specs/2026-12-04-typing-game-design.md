# Competitive Typing Game — System Design & Architecture Specification

> **Status:** Ready for User Approval (Builder Check Complete)  
> **Date:** 2026-12-04  
> **Working Project Name:** `typing-game` (rebrandable via single config)  
> **Project Size:** Full Project (Phased Delivery: Base Website First → Real-Time Multiplayer Later)

---

## 1. Intent & Why

### Primary Goal
Build a polished, live-deployed competitive typing web application that serves as a standout software engineering portfolio piece—demonstrating real-world engineering depth across real-time distributed systems, relational data modeling, end-to-end type safety, automated testing/CI, and explicitly documented architectural trade-offs.

### Secondary Goal
Make the game genuinely fun, fast, and frictionless to play with friends, while structuring user entitlements and layout customization cleanly enough to support optional paid ("Pro") tiers later without a rewrite.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals (v1)
- **Single Player:** Instant-start Passage Sprint with real-time WPM, Net WPM, accuracy, and rich post-match telemetry (per-second WPM chart, error breakdown, slowest words).
- **Multiplayer (Max 4 Players):** Low-latency real-time Passage Sprints with live rival progress bars/cursors, public room discovery (**Quick Play + Public Lobby List + optional unranked Pacer Bot**), and private invite rooms (**shareable URL or 6-character room code**).
- **3 Difficulty Tiers:** `easy` (common words), `medium` (broader vocabulary + capitalization & basic punctuation), and `hard` (curated real passages with full punctuation & numbers).
- **Mode-Specific Typo Rules:** Single Player uses **Free-Flow** (keep typing past mistakes; ≥ 85% accuracy floor for Global Leaderboard); Multiplayer uses **Strict Word Lock** (must fix typos before advancing words).
- **Zero-Friction Guest Play + OAuth Accounts:** Guests play both Single Player and Multiplayer immediately; OAuth sign-in unlocks Global Leaderboard placement, synced settings, and rolling match history.
- **Visual Settings & Pro Layout Customizer:** Free visual themes, fonts, caret styles, and HUD toggles; schema-driven modular `LayoutConfig` engine with 2 free presets and a Pro Layout Customizer gated by `plan: 'free' | 'pro'` (plus a live *"Preview Pro Layout"* mode for portfolio visitors).
- **Global Leaderboard & Bounded Storage:** Fast, indexed global rankings per `(difficulty, mode)` with strict storage caps preventing unbounded database bloat.
- **Portfolio Engineering Bar:** Automated test suite (unit, Durable Object actor, API/DB integration, Playwright E2E), GitHub Actions CI/CD, and documented architecture/trade-offs (`ARCHITECTURE.md`).

### Non-Goals (Deferred to Post-v1 Roadmap)
- Real payment processing / Stripe Checkout & webhooks (Phase 2; entitlement schema & UI gate ship in v1).
- Multi-Round Escalating Series ("Grand Prix / Knockout") and Party Mutators (Sudden Death, Blind Mode) — data model reserves room for `matchFormat` / `modifiers`, not implemented in v1.
- Full ML/statistical anti-cheat enforcement (lightweight server-authoritative hooks & telemetry storage ship in v1).
- In-lobby text/voice chat, custom user-uploaded passages, or native mobile apps.

### Anti-Goals (Failure Modes to Avoid)
- **TypeRacer Clone Aesthetic:** No cartoon cars, cluttered tracks, or dated 2000s UI. The interface must feel modern, minimalist, keyboard-first, and precision-crafted.
- **Login Wall at the Front Door:** Recruiters or friends clicking a link must never be forced to create an account just to play a match.
- **Unbounded Database Growth:** Never store unbounded match histories or rank every match ever played in a hot leaderboard query.
- **Client-Trusted Scores:** Never accept client-computed WPM directly onto the Global Leaderboard.

---

## 3. Architectural Approaches Evaluated

| Approach | Summary | Key Trade-Offs |
|---|---|---|
| **A. Pure SpacetimeDB (Maincloud) + Next.js/React** | Single unified backend: SpacetimeDB handles live rooms, auth (`SpacetimeAuth`), profiles, settings, and bounded PB leaderboards. | **Pros:** Simplest stack, auto-generated TS bindings, sub-10ms live sync, tiered storage.<br>**Cons:** Free tier energy cap (`2,500 TeV/mo` ≈ ~3M reducer calls) requires careful write throttling; reducers cannot make outbound HTTP calls (requires Procedures); clunkier SQL pagination/ranking ergonomics; higher platform lock-in and less standard Postgres resume signal. |
| **B. Hybrid — SpacetimeDB (Live Rooms) + Neon Postgres & Next.js** | Ephemeral real-time rooms in SpacetimeDB; durable accounts, leaderboards, settings, and future billing in Postgres, connected via signed Procedure webhooks. | **Pros:** Solves SpacetimeDB's leaderboard/billing limits while keeping ultra-fast room sync; strong polyglot-persistence resume story.<br>**Cons:** Two distinct backend paradigms (SpacetimeDB module + Next.js/Postgres) to develop, test, and deploy. |
| **C. Cloudflare Durable Objects (WebSockets) + Next.js & Neon Postgres *(Selected)*** | Per-room Cloudflare Durable Object actors (`RoomDO`) for live multiplayer + `LobbyDirectoryDO` for public room discovery; Next.js App Router + Drizzle ORM + Neon Postgres + Better Auth for web, auth, leaderboards, and settings. | **Pros:** Industry-standard stack hiring managers immediately recognize; horizontal scaling per room out of the box (no single-core DB ceiling); **WebSocket Hibernation API** (free tier: 100k reqs/day with **20:1 incoming WS billing ratio** ≈ ~2M incoming WS messages/day free, outgoing broadcasts free, \$0 idle duration; Paid tier \$5/mo); clean SQL leaderboards and zero proprietary DB-logic lock-in.<br>**Cons:** Requires writing our own explicit WebSocket protocol, reconnect handling, and room state sync (which is actually a *plus* for demonstrating systems engineering on a resume). |

**Decision:** **Approach C** was selected by the user to align with industry-standard architecture, straightforward horizontal scaling, and maximum software engineering resume clarity.

---

## 4. Product & Gameplay Specification

### 4.1 Core Game Loop (Passage Sprint)
- Every match (Single Player or Multiplayer) presents a finite shared text prompt.
- **Keyboard-first flow:** Landing page drops the user directly into a ready-to-type Single Player prompt (typing the first character starts the clock; `Tab` + `Enter` restarts immediately with a new prompt). A clean top nav switches between **Solo**, **Multiplayer**, **Leaderboard**, and **Settings / Layout**.
- **Post-match telemetry:** After finishing any sprint, display:
  - Final **Net WPM**, **Gross WPM**, **Accuracy %**, **Elapsed Time**, and **Placement** (multiplayer).
  - **Per-second WPM chart** (1-second buckets captured during the run, rendered as a clean SVG/canvas sparkline).
  - **Error breakdown:** total keystroke errors, corrected vs. uncorrected errors, and top 3 slowest/most-missed words.

### 4.2 Difficulty Tiers & Deterministic Prompt Generation
All prompts are generated deterministically from `(difficulty, promptSeed: uint32)` inside `packages/shared` using a seeded PRNG (`mulberry32`) so the server only needs to transmit `difficulty` and `promptSeed` (never full text payloads on lobby sync, while both server and all 4 clients reconstruct the exact character-for-character prompt):

| Difficulty | Word Count | Source & Rules |
|---|---|---|
| `easy` | **30 words** | Bundled top-200 common lowercase English words; no punctuation, no consecutive duplicate words. |
| `medium` | **45 words** | Bundled top-1,000 English words grouped into 6–10 word pseudo-sentences with sentence-initial capitalization and basic punctuation (`.`, `,`, `?`). |
| `hard` | **50–70 words** | Bundled curated library of 100+ public-domain/original English passages & quotes with full punctuation, capitalization, and occasional numerals. Selected deterministically by `promptSeed % passages.length`. |

*(Builder note: prompt dictionary version is tagged via `PROMPT_BANK_VERSION = 1` in `packages/shared` so future bank updates don't invalidate in-flight seeds.)*

### 4.3 Typing Engine & Scoring Math (`packages/shared`)
Standardized formulas (1 word = 5 characters):
- **Gross WPM:** `((totalCorrectAndIncorrectSubmittedChars / 5) / (elapsedMs / 60_000))`
- **Net WPM (Official Ranked Metric):**
  - Stored as integer **`wpmTenths`** (e.g., `104.3 WPM` → `1043`) for deterministic sorting and tie-breaking without floating-point drift.
  - Formula: `Math.max(0, Math.round((((correctChars / 5) / (elapsedMs / 60_000)) * 10)))` where `correctChars` counts characters matching the target prompt at completion (including spaces after completed words).
- **Accuracy:** Stored as basis points **`accuracyBps`** (`0..10000`, e.g., `98.45%` → `9845`). Formula: `Math.round((correctKeystrokes / Math.max(1, totalKeystrokes)) * 10_000)`.
- **Mode-Specific Typo Rules:**
  - **Single Player (`free_flow`):** Pressing `Space` advances to the next word even if the current word has typos (wrong chars stay highlighted red; skipped chars count as errors; users may backspace into the current word or immediately previous word if not yet finalized—builder call: allow backspacing within the current word only to keep state simple and deterministic). The sprint ends automatically when the user types the final character of the last word (or presses Space after the last word). **Leaderboard eligibility:** requires `accuracyBps >= 8500` (≥ 85.00% accuracy).
  - **Multiplayer (`strict_word_lock`):** Pressing `Space` is **blocked** while the current word contains any typo or is incomplete; the user must backspace and correct the word before advancing. The sprint ends only when the entire prompt is typed accurately (`correctChars === prompt.length`). Every finisher's progress percentage (`completedWords / totalWords`) and finish order are therefore 100% honest.

### 4.4 Accounts, Guests & Authentication
- **Guests (Default Experience):**
  - On first visit, client generates a persistent `guestId` (UUIDv4) and default nickname (`Guest-XXXX`) in `localStorage`. Guests can edit their display name (`2–20` chars, regex `/^[a-zA-Z0-9 _-]+$/`, trimmed).
  - Guests can play Single Player (100% client-side, zero API required), join/create Private Rooms, and join Public Multiplayer rooms.
  - Guests **cannot** submit entries to the Global Leaderboard; post-match banner gently prompts *"Sign in to save your Personal Best to the Global Leaderboard"* (non-blocking).
- **Authenticated Users (Better Auth + OAuth):**
  - OAuth providers: **Google** and **GitHub** (Discord optional via identical provider config).
  - On first login, a unique `displayName` is initialized from OAuth profile (editable in Settings) and `plan` defaults to `'free'`.
  - Unlocks: Global Leaderboard entries, synced visual & layout settings, lifetime `user_stats`, and rolling 25-match history.
- **Auth Bridge to Cloudflare Durable Objects:**
  - Authenticated clients call `POST /api/realtime/token` on `apps/web` to obtain a short-lived **HS256 JWT** (10-minute TTL, signed with shared `REALTIME_JWT_SECRET`) containing `{ sub: userId, name: displayName, isGuest: false, plan }`.
  - Client passes the token via WebSocket subprotocol or query param when connecting to `apps/realtime`. `RoomDO` verifies the JWT signature and expiry locally (zero database round-trip!).
  - Guest clients connect with `{ guestId, name }` and are tagged `isGuest: true` (never eligible for leaderboard settlement).

### 4.5 Multiplayer Room Lifecycle (Max 4 Players)
- **Capacity:** Hard cap of **4 active racers** per room (`MAX_PLAYERS = 4`, reduced from 8 to keep per-room broadcast and server load lean).
- **Private Rooms:**
  - Any user (guest or signed-in) clicks **Create Private Room** → `POST /rooms` on `apps/realtime` allocates a unique 6-character code from unambiguous alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (excluding `0, O, 1, I`) and returns `{ roomCode, inviteUrl: "/room/<roomCode>" }`.
  - Host selects `difficulty` (`easy | medium | hard`), optionally toggles an unranked **Pacer Bot** (target speed `50 | 80 | 110 WPM`), and clicks **Start Match** → 3-second countdown (`3, 2, 1, GO!`) → `racing` → `finished` podium → **Rematch** button resets the room to `waiting` with the same players.
- **Public Rooms (`LobbyDirectoryDO`):**
  - **Quick Play:** Client requests `POST /public/quick-match` with `{ difficulty }`. `LobbyDirectoryDO` returns the oldest `waiting` public room for that difficulty with `< 4` players, or creates a new public room and registers it.
  - **Browse Public Rooms:** Client fetches `GET /public/rooms` (or subscribes/polls every 5s while on the Lobby page) to see open waiting public rooms (`roomCode`, `difficulty`, `playerCount / 4`, `status`).
  - **Auto-Start Rule:** In public rooms, once `>= 2` human players are present, a **10-second auto-start timer** begins (accelerating to **3 seconds** immediately if the room reaches `4/4`; cancelling back to waiting if player count drops below 2).
  - **Solo Demo / Pacer Bot Mode:** If a visitor (e.g., a recruiter testing the live demo alone) is waiting solo in a public or private room, they can click **"Race vs. Pacer Bot"** to launch an immediate **unranked** sprint against a realistic simulated rival (with jittered per-word cadence) so multiplayer UX is always demonstrable in a single browser tab. Triggering this from a public room **immediately delists the room from `LobbyDirectoryDO`** (converting it to an isolated unranked bot session) so Quick Match never routes incoming human players into an active bot match as spectators.
- **Room State Machine (`RoomDO`):**
  - States: `waiting` → `countdown` (3s) → `racing` (hard max timeout: 3 minutes) → `finished` → (`waiting` on Rematch or auto-close).
  - **Post-Match Lifecycle:**
    - *Private rooms:* Host clicks **Rematch** to reset `finished → waiting` with the same roster (promoting any late-joining spectators into active racers).
    - *Public rooms:* After `finished`, a **15-second podium countdown** runs (players also have a **"Leave / Find New Match"** button). When the 15s podium ends: if **≥ 2 human players** remain, the room resets to `waiting`, promotes any spectators, and re-registers in `LobbyDirectoryDO`; if **≤ 1 human player** remains, the room automatically closes, notifies the remaining player to re-queue via Quick Match (or start a solo Pacer Bot match), and deregisters from `LobbyDirectoryDO`.
  - **Late Joiners:** If a room is in `countdown` or `racing` and has `< 4` total connected clients, newcomers join as `spectator` and automatically move into the racer roster on the next Rematch/reset. If 4 slots are occupied, return `ROOM_FULL`.
  - **Disconnects & Reconnects:** If a racer disconnects mid-race, their slot stays reserved for a **10-second grace window** (`reconnecting` badge); reconnecting with the same `playerId` restores their state. If they don't return before the race ends or the 10s grace expires, they are marked `DNF`.
  - **Host Transfer:** If the host leaves a private room, host authority automatically transfers to the earliest-joined remaining human player.
  - **Idle Cleanup:** `RoomDO` schedules a Durable Object Alarm (`ctx.storage.setAlarm`) for **5 minutes** after a room becomes empty or enters `finished` without rematch; when triggered, it deregisters from `LobbyDirectoryDO` and clears its storage.
- **Progress Sync & Rate Limiting:**
  - Clients send `PROGRESS_UPDATE` (`{ completedWords, charIndex, currentWpmTenths, accuracyBps }`) **at most once per completed word or every 250ms**, whichever comes first.
  - `RoomDO` enforces a hard rate limit of **10 messages/sec per socket** (dropping/closing abusive clients) and broadcasts compact room delta snapshots to all connected sockets (outgoing WS broadcasts are free under Cloudflare Hibernation).
  - Clients smoothly interpolate rival progress bars/cursors over 250ms using CSS transitions/`requestAnimationFrame`.

### 4.6 Visual Settings & Pro Layout Customizer
- **Free Visual Settings (`VisualSettings` schema in `packages/shared`):**
  - `theme`: `'obsidian' | 'paper' | 'nord' | 'terminal' | 'warm-sand'` (default: `'obsidian'`)
  - `fontFamily`: `'jetbrains-mono' | 'fira-code' | 'inter'` (default: `'jetbrains-mono'`)
  - `fontSize`: `'sm' | 'md' | 'lg'` (default: `'md'`)
  - `caretStyle`: `'bar' | 'block' | 'underline'` (default: `'bar'`)
  - `smoothCaret`: `boolean` (default: `true`)
  - `showLiveWpm`: `boolean` (default: `true`)
  - `showLiveAccuracy`: `boolean` (default: `true`)
  - `soundEnabled`: `boolean` (default: `false`; subtle synthesized mechanical click via Web Audio API, zero external audio assets needed)
- **Modular Layout Engine (`LayoutConfig` schema in `packages/shared`):**
  - `presetId`: `'minimal' | 'arena' | 'custom'`
  - `raceTrackPosition`: `'top' | 'right' | 'inline-only' | 'hidden'`
  - `typingBoxWidth`: `'narrow' | 'standard' | 'wide'`
  - `sparklinePosition`: `'bottom' | 'sidebar' | 'hidden'`
  - `rivalDisplay`: `'bars' | 'inline-cursors' | 'both'`
  - `hudDensity`: `'compact' | 'standard' | 'detailed'`
- **Entitlement Boundary (Free vs. Future Pro):**
  - **Free tier (`plan === 'free'` or Guest):** Can select between 2 built-in presets (`minimal` and `arena`).
  - **Pro tier (`plan === 'pro'`):** Unlocks the full Layout Customizer (independent control over every `LayoutConfig` field) and persists `activeLayout` custom configurations (`presetId: 'custom'`). *(Spec note: saving multiple named custom presets via `custom_presets` / `customPresets` is deferred to post-v1; the column was dropped in Drizzle migration `0002_*`.)*
  - **Live Preview Sandbox (Portfolio UX):** Any guest or free user can open the Layout Customizer in **"Preview Pro Layout"** mode to interactively rearrange panels and test the layout live in the browser; attempting to **Save** enforces the server-side entitlement check (`403 PRO_REQUIRED`) and displays a clean *"Pro Layout — Coming Soon"* modal (ready to wire to Stripe Checkout in Phase 2).

---

## 5. System Architecture & Data Flow

```mermaid
flowchart LR
    Browser["Browser Client (Next.js / React + Typing Engine)"]

    subgraph WebPlane["Durable Plane (Vercel + Neon Postgres)"]
        NextApp["apps/web (Next.js App Router + Better Auth + Drizzle)"]
        Postgres[("Neon PostgreSQL (Users, PBs, History, Prefs)")]
        NextApp --> Postgres
    end

    subgraph RealtimePlane["Real-Time Plane (Cloudflare Workers)"]
        WorkerRouter["apps/realtime (Worker Router + JWT Verifier)"]
        LobbyDO["LobbyDirectoryDO (Public Rooms & Quick-Match)"]
        RoomDO["RoomDO (1 Actor per Room, Max 4 Players, WS Hibernation)"]
        WorkerRouter --> LobbyDO
        WorkerRouter --> RoomDO
    end

    Browser -- "HTTPS: SSR, OAuth, Leaderboards, Prefs, SP Settlement, Mint WS JWT" --> NextApp
    Browser -- "WSS: Live Room Join, Throttled Progress, Rematch" --> WorkerRouter
    RoomDO -- "HTTPS POST (HMAC-SHA256 Signed Settlement on Match Finish)" --> NextApp
```

### 5.1 Monorepo Structure (`pnpm` workspaces)
- `packages/shared` — Zero-framework pure TypeScript package:
  - Deterministic prompt generator (`generatePrompt(difficulty, seed)`) + word lists + curated `hard` passage bank (`PROMPT_BANK_VERSION = 1`).
  - Pure typing engine reducer (`applyKeystroke`, `calculateMetrics`) supporting both `free_flow` and `strict_word_lock`.
  - Zod schemas for all WebSocket client↔server messages, API payloads, `VisualSettings`, and `LayoutConfig`.
  - HMAC settlement payload signing & verification helpers (Web Crypto API, compatible with both Node/Next.js and Cloudflare Workers).
- `apps/web` — Next.js App Router (TypeScript, Tailwind CSS):
  - Pages: `/` (instant Single Player arena), `/multiplayer` (Quick Play, Public Lobby Browser, Create/Join Private Room), `/room/[code]` (live multiplayer race), `/leaderboard` (Global Leaderboard with difficulty & mode filters), `/settings` (Visual Settings + Layout Customizer), `/profile` (signed-in Personal Bests & rolling 25-match history).
  - API Routes: Better Auth (`/api/auth/[...all]`), `/api/realtime/token`, `/api/singleplayer/start`, `/api/singleplayer/finish`, `/api/leaderboard`, `/api/preferences`, `/api/profile`, `/api/internal/matches/settle`.
- `apps/realtime` — Cloudflare Workers + Durable Objects (TypeScript, Wrangler):
  - `LobbyDirectoryDO`: tracks open public rooms (max 500 active entries, SQLite-backed), serves Quick Play & public room list.
  - `RoomDO`: SQLite-backed Durable Object using the **WebSocket Hibernation API** (`ctx.acceptWebSocket`, `webSocketMessage`, `webSocketClose`, `alarm`). Owns authoritative countdown, prompt seed, Strict Word Lock progress validation, Pacer Bot timer/alarm, and signed match settlement.

---

## 6. Database Schema & Overflow Prevention (Neon PostgreSQL + Drizzle)

All tables use Drizzle ORM with explicit migrations.

### 6.1 Tables
1. **`users`** (Better Auth core + custom fields):
   - `id` (text PK), `email` (unique), `display_name` (text, 2–20 chars), `image` (text nullable), `plan` (`'free' | 'pro'`, default `'free'`), `created_at`, `updated_at`.
2. **`user_preferences`**:
   - `user_id` (text PK, FK → `users.id` ON DELETE CASCADE)
   - `visual_settings` (JSONB, validated against `VisualSettingsSchema`)
   - `active_layout` (JSONB, validated against `LayoutConfigSchema`)
   - *(Note: `custom_presets` was dropped in migration `0002_*`; named custom presets are deferred to post-v1.)*
   - `updated_at` (timestamp)
3. **`user_stats`** (Constant-size lifetime rollup — 1 row per user):
   - `user_id` (text PK, FK → `users.id` ON DELETE CASCADE)
   - `games_played` (int, default 0)
   - `multiplayer_wins` (int, default 0)
   - `total_words_typed` (int, default 0)
   - `avg_wpm_tenths` (int, default 0 — updated via incremental running average)
   - `updated_at` (timestamp)
4. **`leaderboard_entries`** *(Bounded Personal Best Table — Prevents DB Overflow)*:
   - Composite PK: `(user_id, difficulty, mode)` where `difficulty IN ('easy','medium','hard')` and `mode IN ('single','multiplayer')`.
   - Columns: `best_wpm_tenths` (int), `accuracy_bps` (int), `match_id` (text), `achieved_at` (timestamp).
   - Index: `idx_leaderboard_rank ON (difficulty, mode, best_wpm_tenths DESC, achieved_at ASC)`.
   - **Why this prevents overflow:** Every user can own **at most 6 rows total** (3 difficulties × 2 modes), forever. Upserts execute atomically (`ON CONFLICT (user_id, difficulty, mode) DO UPDATE SET ... WHERE EXCLUDED.best_wpm_tenths > leaderboard_entries.best_wpm_tenths`). Even 100,000 registered users = ≤ 600,000 tiny rows (~50 MB total) with sub-5ms Top-100 index scans.
5. **`recent_matches`** *(Rolling Bounded History — Prevents DB Overflow)*:
   - `id` (text PK — idempotency key; prevents duplicate settlement retries!)
   - `user_id` (text, FK → `users.id` ON DELETE CASCADE)
   - `mode` (`'single' | 'multiplayer'`), `room_type` (`'solo' | 'public' | 'private'`), `difficulty` (`'easy' | 'medium' | 'hard'`)
   - `is_ranked` (boolean default true — `false` for Single Player `< 85%` accuracy or solo Pacer Bot runs)
   - `wpm_tenths` (int), `gross_wpm_tenths` (int), `accuracy_bps` (int), `duration_ms` (int)
   - `placement` (int nullable), `player_count` (int default 1)
   - `flagged` (boolean default false), `flag_reason` (text nullable)
   - `telemetry_summary` (JSONB nullable: `{ meanIkiMs, stdDevIkiMs, pasteBlockedCount }`) — lightweight future anti-cheat hook
   - `created_at` (timestamp)
   - Index: `idx_recent_matches_user ON (user_id, created_at DESC)`.
   - **Pruning rule:** Inside the same settlement transaction that inserts a row into `recent_matches`, delete any rows for that `user_id` ranked beyond the **25 most recent** (`OFFSET 25`). Storage stays strictly `O(users)`, never `O(lifetime_games)`.

---

## 7. Result Settlement, Security & Lightweight Anti-Cheat Hooks

### 7.1 Single-Player Settlement (Signed-In Users Only)
1. Client calls `POST /api/singleplayer/start` with `{ difficulty }`. Server generates `{ sessionId, difficulty, promptSeed, issuedAt }` and signs it with HMAC-SHA256 (`SINGLEPLAYER_SIGNING_SECRET`), returning the signed token. Client sends `{ token, clientDurationMs, ... }` on finish, and server verifies `clientDurationMs <= (now - issuedAt) + 500` AND `clientDurationMs >= minPlausibleMs` (preventing forged short durations).
2. Client posts `{ token, correctChars, totalKeystrokes, correctKeystrokes, clientDurationMs, telemetrySummary }` to `POST /api/singleplayer/finish`.
3. Server verifies HMAC signature, checks replay (`sessionId` not already settled in `recent_matches`), computes authoritative `wpmTenths` and `accuracyBps`, checks plausibility ceiling (`wpmTenths <= 2600`, i.e., 260.0 WPM; above ceiling sets `flagged = true`), and determines `is_ranked = (accuracyBps >= 8500 && !flagged)`.
4. **Persistence:** Always records the run in `recent_matches` (pruned to 25) and updates `user_stats` (`games_played`, `total_words_typed`, `avg_wpm_tenths`); **only upserts `leaderboard_entries` when `is_ranked === true`**.

### 7.2 Multiplayer Settlement (`RoomDO` → `apps/web`)
- **Eligibility Rules:**
  - **Global Multiplayer WPM Leaderboard (`is_ranked = true`):** Eligible in **both Public and Private rooms** whenever `humanPlayerCount >= 2` (Guests count toward the 2-human minimum) AND `pacerBotEnabled === false` AND `!flagged`.
  - **`multiplayer_wins` Counter:** Increments **only in Public rooms** (`room_type === 'public'` && `placement === 1` && `is_ranked === true`) to prevent private-room win-farming against alt guest tabs.
  - **Personal Match History (`recent_matches`):** All completed matches for authenticated players—including unranked solo Pacer Bot runs (`is_ranked = false`)—are settled to `recent_matches` (pruned to 25) and update `games_played` / `total_words_typed` / `avg_wpm_tenths`, while skipping `leaderboard_entries` and `multiplayer_wins` when `is_ranked === false`.
- `RoomDO` records `raceStartedAt` when the 3-second countdown hits `GO!` and validates each player's `FINISH` event against `prompt.length` (Strict Word Lock guarantees full prompt completion) and server elapsed clock (`now - raceStartedAt`).
- When all connected racers finish (or the 3-minute max race timer / DNF timeout expires), if at least one authenticated player participated, `RoomDO` sends a single `POST /api/internal/matches/settle` request containing `matchId`, `roomType` (`'public' | 'private'`), `difficulty`, `humanPlayerCount`, `pacerBotEnabled`, and the array of authenticated player results, signed with `X-Signature: sha256=<HMAC>` using `INTERNAL_SETTLEMENT_SECRET` (with timestamp replay window ±60s).
- `apps/web` verifies the HMAC signature, applies idempotency on `(matchId, userId)`, runs the plausibility check (`<= 260 WPM`), and atomically updates `user_stats`, `leaderboard_entries` (if ranked), and `recent_matches` (pruned to 25).
- Failed settlement HTTP calls retry up to 3 times with exponential backoff via `ctx.waitUntil` / DO Alarm so transient Vercel cold starts never drop a match result.

### 7.3 Lightweight Anti-Cheat Foundations (Future-Ready, Zero v1 Bloat)
- `paste` / `drop` events blocked on the typing input (and counted in `pasteBlockedCount`).
- Server-authoritative clocks & prompt seeds for all ranked matches.
- Plausibility ceiling (`260 WPM`) flags anomalies without hard-banning in v1.
- Optional `telemetry_summary` JSONB (`meanIkiMs`, `stdDevIkiMs`, `pasteBlockedCount`) captured cheaply on the client and persisted on `recent_matches` so future anomaly-detection rules (e.g., impossibly low inter-keystroke variance typical of naive auto-typers) can be added later with zero schema migration.

---

## 8. Scaling Ladder (10 Users → 100k+ Users)

| Stage | Traffic | Architecture & Cost |
|---|---|---|
| **Stage 1: Launch & Portfolio** | 0–1,000 DAU | **\$0/mo:** Vercel Hobby + Neon Free (0.5 GB Postgres) + Cloudflare Workers Free (100k reqs/day, 20:1 WS Hibernation ≈ ~2M incoming WS msgs/day). Bounded tables keep Postgres < 20 MB. |
| **Stage 2: Growth** | 1,000–20,000 DAU | **~\$25–45/mo:** Upgrade Cloudflare Workers Paid (\$5/mo) + Neon Launch (pooled connections). Add **Upstash Redis Sorted Sets (`ZSET`)** per `(difficulty, mode)` for `O(log N)` global rank lookups and cached Top-100 pages (replacing direct SQL rank counts on high traffic). |
| **Stage 3: Viral Scale** | 20,000+ DAU | `RoomDO` already scales horizontally 1-actor-per-room across Cloudflare's edge with zero code change! Shard `LobbyDirectoryDO` by `(region, difficulty)`, buffer `RoomDO → Postgres` settlements through **Cloudflare Queues** to absorb burst writes, and enable Postgres read replicas. |

---

## 9. Testing, CI/CD & Portfolio Deliverables

### Automated Testing Pyramid
1. **Unit Tests (`packages/shared` — Vitest):** Free-Flow vs. Strict Word Lock typing transitions, WPM / Net WPM / accuracy math edge cases, deterministic prompt generation across seeds, Zod schema validation, HMAC signing/verification.
2. **Real-Time Actor Tests (`apps/realtime` — Vitest + `@cloudflare/vitest-pool-workers`):** 4-player room cap (`ROOM_FULL`), Strict Word Lock completion validation, 10s disconnect grace + DNF, private host auto-transfer, public Quick-Match & auto-start countdown, idle alarm cleanup, signed settlement payload generation.
3. **API & DB Integration Tests (`apps/web` — Vitest):** Personal Best upsert (keeps higher WPM, ignores lower), rolling 25-match pruning, Single Player accuracy floor (`< 85%` rejected from leaderboard), plausibility ceiling flagging (`> 260 WPM`), Pro layout entitlement enforcement (`403` for free users), HMAC verification on internal settlement endpoint.
4. **End-to-End Tests (Playwright):** Guest completes a Single Player sprint and views post-match chart; two browser contexts create and join a Private Room via 6-char room code and race to completion; Global Leaderboard renders filtered tabs; Pro Layout Preview works without login.

### CI/CD (GitHub Actions)
- **On every PR:** `pnpm lint` → `pnpm typecheck` → `pnpm test` (unit + Durable Objects + API integration) → Playwright E2E smoke suite.
- **On merge to `main`:** Deploy `apps/web` to Vercel and `apps/realtime` via `wrangler deploy` to Cloudflare Workers (plus Drizzle migration check).

### Resume-Grade Documentation
- `README.md`: Live demo link, screenshots/GIF, feature overview, one-command local dev setup (`pnpm dev`), test instructions.
- `ARCHITECTURE.md`: Mermaid diagrams + concise ADRs documenting (1) Cloudflare Durable Objects vs. SpacetimeDB, (2) bounded PB + rolling-25 DB overflow prevention, (3) WebSocket Hibernation throttling & 20:1 billing math, (4) server-authoritative signed settlement, and (5) the 3-stage scaling ladder.

---

## 10. Phased Delivery Strategy

Per user direction, **base website development ships first**, and **real-time multiplayer is deferred to later phases** so each milestone produces a complete, tested, deployable product:

1. **Phase 1 — Base Website Core (Monorepo, Typing Engine, Single Player & Customization):**
   - `pnpm` monorepo scaffolding, `packages/shared` (deterministic prompt generator, Free-Flow & Strict Word Lock state machine, WPM/accuracy math, Zod schemas, `VisualSettings` & `LayoutConfig`), `apps/web` Next.js Single Player arena, post-match telemetry sparkline & error breakdown, Visual Settings, and Pro Layout Customizer (with live preview mode).
2. **Phase 2 — Accounts, Persistence, Global Leaderboard & CI/CD:**
   - Neon PostgreSQL + Drizzle migrations (`users`, `user_preferences`, `user_stats`, bounded `leaderboard_entries`, rolling-25 `recent_matches`), Better Auth (Google + GitHub OAuth), signed Single-Player settlement (`/api/singleplayer/start` & `/finish`), Global Leaderboard (`/leaderboard`), Profile & Match History (`/profile`), Pro entitlement gating (`/api/preferences`), GitHub Actions CI + Playwright E2E + Vercel deployment.
3. **Phase 3 — Real-Time Multiplayer (Later Phase — Cloudflare Durable Objects):**
   - `apps/realtime` Cloudflare Workers (`RoomDO` with WebSocket Hibernation API + `LobbyDirectoryDO`), `/api/realtime/token` JWT bridge, `/api/internal/matches/settle` HMAC settlement, `/multiplayer` Quick Play + Public Lobby Browser + Private Room creation, `/room/[code]` live 4-player Strict Word Lock race UI + Pacer Bot, Durable Object actor tests + 2-tab Playwright E2E + Cloudflare Workers deployment.
4. **Phase 4 — Portfolio Polish & Post-v1 Roadmap:**
   - `ARCHITECTURE.md` with ADRs & benchmarks; optional future phases for Stripe Checkout/webhooks (wiring `plan: 'pro'`), Multi-Round Escalating Series, Party Mutators, and Upstash Redis leaderboard caching.

---

## 11. Calls Made by Architect vs. Left to the Builder

### Calls Made During Design (Reviewable by User)
- Single Player accuracy floor for Global Leaderboard set to **≥ 85.00% (`8500` bps)** and plausibility ceiling set to **260.0 WPM (`2600` tenths)**.
- Free-Flow backspacing scoped to the **current word** for clean deterministic typing state.
- Rolling match history capped at **25 matches per user**; room idle cleanup alarm set to **5 minutes**; disconnect grace window set to **10 seconds**; public room auto-start set to **10 seconds** (3 seconds when 4/4 full); public room post-match podium timer set to **15 seconds** (closing & delisting automatically if ≤ 1 human remains); max race timeout set to **3 minutes**.
- Progress update throttle set to **per completed word or 250ms** (hard server rate limit: 10 msg/sec).
- Better Auth configured for **Google + GitHub** OAuth out of the box.

### Left to the Builder (Implementation Details)
- Exact Tailwind visual styling, theme CSS color palettes, and micro-animation curves (must adhere to clean, modern, non-clone aesthetic).
- Curating the ~100–150 public-domain/original passages for `hard` mode and the top-200 / top-1,000 English word lists.
- Web Audio API key-click oscillator parameters and SVG sparkline implementation details.
- Exact ESLint/Prettier/tsconfig rules and local development convenience scripts (e.g., local Postgres via Docker or Neon dev branch).
