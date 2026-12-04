# Phase 1 — Base Website Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and verify the complete Phase 1 base website — a `pnpm` TypeScript monorepo with a pure shared typing engine (`packages/shared`) and a polished, keyboard-first Next.js Single Player typing arena (`apps/web`) featuring 3 difficulty tiers, post-match telemetry, free visual settings, and the schema-driven Pro Layout Customizer with live preview sandbox.

**Architecture:** `packages/shared` holds zero-framework domain logic (seeded PRNG prompt generation, bundled word/passage banks, Free-Flow & Strict Word Lock typing state machine, WPM/accuracy math, and Zod-validated config schemas). `apps/web` is a Next.js App Router application styled with Tailwind CSS v4 that consumes `packages/shared`, persists guest preferences in `localStorage`, and renders the Single Player arena, SVG telemetry charts, and entitlement-gated Layout Customizer—cleanly prepared for Phase 2 (Neon Postgres + Better Auth + Leaderboard) and Phase 3 (Cloudflare Durable Objects Multiplayer).

**Tech Stack:** Node 24 LTS, `corepack pnpm` workspaces, TypeScript 5.x, Next.js (App Router), React 19, Tailwind CSS v4, Zod, Vitest, React Testing Library, Web Audio API.

**Spec:** `docs/superpowers/specs/2026-12-04-typing-game-design.md`

---

## Global Constraints

- **Windows PowerShell note:** Use `corepack pnpm` (avoid bare `npm.ps1` shims if PowerShell script execution is restricted) and forward slashes in code/imports.
- **Difficulty tiers & word counts:** `easy` = exactly 30 words (top-200 lowercase English, no punctuation, no consecutive duplicates); `medium` = exactly 45 words (top-1,000 English, 6–10 word pseudo-sentences with sentence-initial capitalization and `.`, `,`, `?`); `hard` = 50–70 word curated passages (100+ passages, full punctuation/capitalization/occasional numerals, selected by `seed % passages.length`). Tag bank with `PROMPT_BANK_VERSION = 1`.
- **Typing rules:** Single Player uses `free_flow` (Space advances past errors; Backspace scoped strictly to current word; sprint ends on final character of last word or Space after last word); Multiplayer engine support uses `strict_word_lock` (Space blocked while current word has typos or is incomplete; ends only when `correctChars === prompt.length`).
- **Scoring math:** 1 word = 5 characters. `wpmTenths = Math.max(0, Math.round(((correctChars / 5) / (elapsedMs / 60_000)) * 10))`. `accuracyBps = Math.round((correctKeystrokes / Math.max(1, totalKeystrokes)) * 10_000)`. Single-player leaderboard eligibility floor: `accuracyBps >= 8500`. Plausibility ceiling: `wpmTenths <= 2600`.
- **Visual Settings & Layout Engine:** 5 themes (`obsidian` default, `paper`, `nord`, `terminal`, `warm-sand`), 3 fonts (`jetbrains-mono` default, `fira-code`, `inter`), 3 sizes (`sm`, `md`, `lg`), 3 caret styles (`bar`, `block`, `underline`), smooth caret toggle, live WPM/accuracy toggles, synthesized Web Audio click toggle (`soundEnabled: false` default). 2 free layout presets (`minimal`, `arena`); custom layout editing works in live *"Preview Pro Layout"* mode for guests/free users, while saving enforces `plan === 'pro'`.
- **Guest identity:** Auto-generated UUIDv4 `guestId` and editable `displayName` (`Guest-XXXX`, 2–20 chars, `/^[a-zA-Z0-9 _-]+$/`). Zero login walls.
- **Anti-goal:** Modern, minimalist, keyboard-first competitive craft — never a cartoon TypeRacer clone.

## Review Focus

1. **Zero or sub-millisecond elapsed time (`elapsedMs <= 0`)** → `calculateMetrics` must never return `Infinity` or `NaN`; return `0` WPM when `elapsedMs <= 0` and clamp tiny positive durations safely. *(Pinned in Task 4)*
2. **Non-character keys (`Shift`, `Control`, `Alt`, `Meta`, `CapsLock`, `Escape`) and `paste`/`drop` injection** → modifier keys must not mutate prompt state or increment errors; paste/drop must be prevented and increment `pasteBlockedCount`. *(Pinned in Task 4 & Task 6)*
3. **Corrupted or outdated `localStorage` payloads (or unavailable storage during SSR)** → client storage loader must validate with Zod, fall back cleanly to defaults, and never crash hydration. *(Pinned in Task 5)*
4. **Mid-sprint difficulty switch or `Tab`+`Enter` quick restart** → must cancel active 1-second telemetry intervals, clear timers/buckets, and generate a fresh seeded prompt without leaking prior run metrics. *(Pinned in Task 6)*
5. **Short sprint producing `0` or `1` one-second WPM bucket (or `0` max WPM)** → `WpmSparkline` SVG coordinate math must never divide by zero or produce `NaN` path attributes. *(Pinned in Task 7)*

---

## File Structure Map (Phase 1)

```text
typing-game/
├── .gitignore
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── packages/
│   └── shared/
│       ├── package.json
│       ├── tsconfig.json
│       ├── vitest.config.ts
│       └── src/
│           ├── index.ts
│           ├── schemas/
│           │   ├── settings.ts          # VisualSettings, LayoutConfig, THEMES, presets, GuestIdentity
│           │   └── telemetry.ts         # Difficulty, TypingMode, TelemetrySummary, MatchResult
│           ├── prompts/
│           │   ├── prng.ts              # mulberry32 seeded PRNG
│           │   ├── word-banks.ts        # PROMPT_BANK_VERSION, EASY_WORDS (200), MEDIUM_WORDS (1000), HARD_PASSAGES (100+)
│           │   └── generator.ts         # generatePrompt(difficulty, seed)
│           └── engine/
│               ├── metrics.ts           # WPM/Net WPM/accuracy math, buckets, hardest words, IKI stats
│               └── typing-engine.ts     # Pure reducer: createTypingState, applyKeystroke, recordPasteBlocked
└── apps/
    └── web/
        ├── package.json
        ├── next.config.ts
        ├── tsconfig.json
        ├── vitest.config.ts
        ├── postcss.config.mjs
        └── src/
            ├── app/
            │   ├── globals.css          # Theme CSS custom properties + Tailwind v4
            │   ├── layout.tsx           # Fonts (JetBrains Mono, Fira Code, Inter), PreferencesProvider, AppNav
            │   ├── page.tsx             # Solo Typing Arena landing page
            │   ├── settings/page.tsx    # Visual Settings + Pro Layout Customizer
            │   ├── multiplayer/page.tsx # Phase 3 roadmap placeholder (links cleanly from nav)
            │   └── leaderboard/page.tsx # Phase 2 roadmap placeholder (links cleanly from nav)
            ├── lib/
            │   ├── storage.ts           # Zod-validated localStorage guest/settings/layout store
            │   └── sound.ts             # Web Audio API synthesized mechanical key-click
            └── components/
                ├── PreferencesProvider.tsx
                ├── AppNav.tsx
                ├── TypingArena.tsx
                ├── LiveHud.tsx
                ├── WpmSparkline.tsx
                ├── MatchResults.tsx
                ├── VisualSettingsPanel.tsx
                └── LayoutCustomizer.tsx
```

---

## Tasks

### Task 1: Git & `pnpm` Monorepo Scaffolding

**Files:**
- Create: `.gitignore`, `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`
- Create: `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/vitest.config.ts`, `packages/shared/src/index.ts`
- Create: `apps/web/package.json`, `apps/web/next.config.ts`, `apps/web/tsconfig.json`, `apps/web/postcss.config.mjs`, `apps/web/vitest.config.ts`, `apps/web/src/app/globals.css`, `apps/web/src/app/layout.tsx`, `apps/web/src/app/page.tsx`
- Test: `packages/shared/src/__tests__/smoke.test.ts`, `apps/web/src/__tests__/smoke.test.tsx`

**Interfaces:**
- Consumes: None
- Produces: Workspace scripts (`corepack pnpm test`, `corepack pnpm typecheck`, `corepack pnpm build`), package `@typing-game/shared` resolved by `apps/web` via `"workspace:*"` and `transpilePackages: ["@typing-game/shared"]`.

- [ ] **Step 1: Initialize Git repository and root workspace config**
  Initialize git (`git init`), create `.gitignore` (ignoring `node_modules`, `.next`, `dist`, `.env*`, `coverage`), `pnpm-workspace.yaml` (`packages: ["apps/*", "packages/*"]`), `tsconfig.base.json` (strict TS, `moduleResolution: "bundler"`), and root `package.json` with scripts `dev`, `build`, `typecheck`, `test`.
- [ ] **Step 2: Scaffold `packages/shared` and `apps/web` packages**
  Configure `@typing-game/shared` (dependencies: `zod`; devDependencies: `typescript`, `vitest`) and `@typing-game/web` (dependencies: `next`, `react`, `react-dom`, `@typing-game/shared: workspace:*`; devDependencies: `tailwindcss`, `@tailwindcss/postcss`, `typescript`, `@types/react`, `@types/node`, `vitest`, `@vitejs/plugin-react`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`). Ensure `apps/web/next.config.ts` sets `transpilePackages: ["@typing-game/shared"]`.
- [ ] **Step 3: Write workspace smoke tests**
  - `packages/shared/src/__tests__/smoke.test.ts`: asserts `SHARED_VERSION === "0.1.0"`.
  - `apps/web/src/__tests__/smoke.test.tsx`: imports `SHARED_VERSION` from `@typing-game/shared` and renders minimal `HomePage`, asserting it mounts without error.
- [ ] **Step 4: Install dependencies and verify test, typecheck, and build**
  Run: `corepack pnpm install && corepack pnpm test && corepack pnpm typecheck && corepack pnpm build`
  Expected: All smoke tests PASS, zero TypeScript errors, Next.js production build succeeds.
- [ ] **Step 5: Commit**
  `git add . && git commit -m "chore: scaffold pnpm monorepo with shared package and Next.js web app"`

---

### Task 2: Shared Config Schemas, Theme Registry & Layout Engine Types (`packages/shared`)

**Files:**
- Create: `packages/shared/src/schemas/settings.ts`
- Create: `packages/shared/src/schemas/telemetry.ts`
- Modify: `packages/shared/src/index.ts`
- Test: `packages/shared/src/schemas/__tests__/settings.test.ts`, `packages/shared/src/schemas/__tests__/telemetry.test.ts`

**Interfaces:**
- Consumes: `zod`
- Produces:
  - `ThemeIdSchema`, `FontFamilySchema`, `FontSizeSchema`, `CaretStyleSchema`, `VisualSettingsSchema`, `type VisualSettings`, `DEFAULT_VISUAL_SETTINGS`, `THEMES: Record<ThemeId, ThemePalette>`
  - `LayoutPresetIdSchema`, `LayoutConfigSchema`, `type LayoutConfig`, `BUILT_IN_LAYOUT_PRESETS: Record<'minimal' | 'arena', LayoutConfig>`, `DEFAULT_LAYOUT_CONFIG`, `CustomLayoutPresetSchema`, `CustomPresetsArraySchema` (max 5 items)
  - `DisplayNameSchema` (trimmed, 2–20 chars, `/^[a-zA-Z0-9 _-]+$/`), `GuestIdentitySchema`, `type GuestIdentity`, `PlanSchema` (`'free' | 'pro'`)
  - `DifficultySchema` (`'easy' | 'medium' | 'hard'`), `TypingModeSchema` (`'free_flow' | 'strict_word_lock'`), `TelemetrySummarySchema`, `WordTimingSchema`, `WpmBucketSchema`, `MatchResultSchema`

- [ ] **Step 1: Write failing schema tests**
  In `settings.test.ts` and `telemetry.test.ts`, test:
  - `DEFAULT_VISUAL_SETTINGS` parses cleanly and matches spec defaults (`theme: 'obsidian'`, `fontFamily: 'jetbrains-mono'`, `fontSize: 'md'`, `caretStyle: 'bar'`, `smoothCaret: true`, `showLiveWpm: true`, `showLiveAccuracy: true`, `soundEnabled: false`).
  - `THEMES` defines all 5 keys (`obsidian`, `paper`, `nord`, `terminal`, `warm-sand`) with non-empty CSS color tokens (`bg`, `surface`, `text`, `muted`, `accent`, `error`, `caret`).
  - `BUILT_IN_LAYOUT_PRESETS.minimal` and `BUILT_IN_LAYOUT_PRESETS.arena` parse cleanly against `LayoutConfigSchema`.
  - `CustomPresetsArraySchema` accepts 5 presets and rejects 6 presets.
  - `DisplayNameSchema` accepts `"Alex_99"` and `"Guest-4821"`, trims whitespace, and rejects `"a"` (too short), 21-char strings, and `"bad<script>"`.
  - `MatchResultSchema` validates `wpmTenths` (non-negative int) and `accuracyBps` (`0..10000`).
- [ ] **Step 2: Run tests to verify they fail**
  Run: `corepack pnpm --filter @typing-game/shared test`
  Expected: FAIL with missing module errors.
- [ ] **Step 3: Implement `settings.ts`, `telemetry.ts`, and re-export from `src/index.ts`**
  Define all Zod schemas, TypeScript inferred types, defaults, built-in presets, and the 5 high-contrast theme palettes.
- [ ] **Step 4: Run tests and typecheck to verify they pass**
  Run: `corepack pnpm --filter @typing-game/shared test && corepack pnpm typecheck`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git add packages/shared && git commit -m "feat(shared): add Zod schemas for visual settings, layout config, themes, and telemetry"`

---

### Task 3: Deterministic Prompt Generator & Curated Word/Passage Banks (`packages/shared`)

**Files:**
- Create: `packages/shared/src/prompts/prng.ts`
- Create: `packages/shared/src/prompts/word-banks.ts`
- Create: `packages/shared/src/prompts/generator.ts`
- Modify: `packages/shared/src/index.ts`
- Test: `packages/shared/src/prompts/__tests__/generator.test.ts`

**Interfaces:**
- Consumes: `Difficulty` from `../schemas/telemetry`
- Produces:
  - `mulberry32(seed: number): () => number`
  - `PROMPT_BANK_VERSION = 1`
  - `EASY_WORDS: readonly string[]` (200 unique common lowercase words)
  - `MEDIUM_WORDS: readonly string[]` (1,000 unique English words)
  - `HARD_PASSAGES: readonly { id: string; text: string; attribution: string }[]` (at least 100 curated public-domain/original passages, each 50–70 words)
  - `generatePrompt(difficulty: Difficulty, seed: number): GeneratedPrompt` returning `{ difficulty, seed, bankVersion: number, words: string[], text: string, attribution?: string }`

- [ ] **Step 1: Write failing prompt generator tests**
  In `generator.test.ts`, assert:
  - Determinism: calling `generatePrompt(d, 123456)` twice yields deep-equal results across all 3 difficulties, and boundary seeds `0` and `0xffffffff` work without throwing or producing `undefined`.
  - Bank integrity: `EASY_WORDS.length === 200` (all unique lowercase `/^[a-z]+$/`), `MEDIUM_WORDS.length === 1000` (all unique lowercase `/^[a-z]+$/`), `HARD_PASSAGES.length >= 100`, and **every** passage in `HARD_PASSAGES` has `50 <= wordCount <= 70` and no double spaces or trailing whitespace.
  - `easy`: `words.length === 30`, lowercase only, no punctuation, and zero consecutive duplicate words (`words[i] !== words[i - 1]`).
  - `medium`: `words.length === 45`, first word starts with uppercase, last word ends with `.` or `?`, and contains capitalized sentence starts and punctuation (`.`, `,`, or `?`).
  - `hard`: `text === words.join(' ')`, `50 <= words.length <= 70`, includes `attribution`.
- [ ] **Step 2: Run tests to verify they fail**
  Run: `corepack pnpm --filter @typing-game/shared test`
  Expected: FAIL with missing module errors.
- [ ] **Step 3: Implement `prng.ts`, `word-banks.ts`, `generator.ts`, and re-export**
  Implement unsigned 32-bit `mulberry32`, populate the 200 `EASY_WORDS`, 1,000 `MEDIUM_WORDS`, and 100+ clean 50–70 word `HARD_PASSAGES`, and implement `generatePrompt(difficulty, seed)` with normalized `seed >>> 0`.
- [ ] **Step 4: Run tests and typecheck**
  Run: `corepack pnpm --filter @typing-game/shared test && corepack pnpm typecheck`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git add packages/shared && git commit -m "feat(shared): implement deterministic prompt generator and difficulty word/passage banks"`

---

### Task 4: Pure Typing Engine State Machine & Scoring Math (`packages/shared`)

**Files:**
- Create: `packages/shared/src/engine/metrics.ts`
- Create: `packages/shared/src/engine/typing-engine.ts`
- Modify: `packages/shared/src/index.ts`
- Test: `packages/shared/src/engine/__tests__/metrics.test.ts`, `packages/shared/src/engine/__tests__/typing-engine.test.ts`

**Interfaces:**
- Consumes: `TypingMode`, `TelemetrySummary`, `WordTiming`, `WpmBucket` from `../schemas/telemetry`
- Produces:
  - Constants: `MIN_RANKED_ACCURACY_BPS = 8500`, `MAX_PLAUSIBLE_WPM_TENTHS = 2600`
  - `calculateMetrics(input: MetricsInput): ComputedMetrics` (`wpmTenths`, `grossWpmTenths`, `accuracyBps`, `isLeaderboardEligible`, `isPlausible`)
  - `computeTelemetrySummary(keystrokeTimestampsMs: number[], pasteBlockedCount: number): TelemetrySummary`
  - `extractHardestWords(wordTimings: WordTiming[], limit?: number): WordTiming[]`
  - `createTypingState(promptText: string, mode: TypingMode): TypingState`
  - `applyKeystroke(state: TypingState, event: KeystrokeEvent): TypingState` (`event: { key: string; timestampMs: number }`)
  - `recordPasteBlocked(state: TypingState): TypingState`
  - `buildWpmBuckets(state: TypingState, nowMs: number): WpmBucket[]`
  - `type CompletedSprint` (`{ difficulty: Difficulty; promptSeed: number; metrics: ComputedMetrics; elapsedMs: number; buckets: WpmBucket[]; hardestWords: WordTiming[]; telemetry: TelemetrySummary; correctedErrors: number; uncorrectedErrors: number }`)

- [ ] **Step 1: Write failing metrics & typing engine tests**
  - In `metrics.test.ts`:
    - Exact math: 250 correct chars in 60,000ms → `wpmTenths === 500` (50.0 WPM); 300 correct chars in 30,000ms → `wpmTenths === 1200` (120.0 WPM).
    - **Review Focus #1:** `elapsedMs <= 0` returns `wpmTenths === 0`, `grossWpmTenths === 0` (never `NaN`/`Infinity`); `totalKeystrokes === 0` returns `accuracyBps === 10000`.
    - Boundaries: `accuracyBps === 8500` → `isLeaderboardEligible === true`; `8499` → `false`. `wpmTenths === 2600` → `isPlausible === true`; `2601` → `false`.
    - `computeTelemetrySummary` computes accurate `meanIkiMs` and `stdDevIkiMs` (returns `0` for `< 2` keystrokes).
    - `extractHardestWords` ranks words with errors / slowest duration first and caps at `limit = 3`.
  - In `typing-engine.test.ts`:
    - Status starts `'idle'`, transitions to `'running'` on first printable keystroke (setting `startedAtMs`), ignores `Space` while `'idle'`.
    - **Review Focus #2:** Non-character keys (`Shift`, `Control`, `Alt`, `Meta`, `CapsLock`, `Escape`, `ArrowLeft`) leave state unchanged and do not increment `totalKeystrokes` or errors; `recordPasteBlocked` increments `pasteBlockedCount`.
    - **`free_flow` mode:** typing wrong char marks error, pressing `Space` advances to next word leaving uncorrected error recorded; `Backspace` deletes within current word only and **cannot** cross back into previous completed word; sprint finishes (`status === 'finished'`) when typing the last character of the final word (or pressing Space after typing the final word).
    - **`strict_word_lock` mode:** pressing `Space` when current word has any error OR is incomplete does **not** advance (`currentWordIndex` unchanged, blocks advancement); fixing via `Backspace` and retyping allows `Space` to advance; sprint finishes **only** when the final word matches target with zero errors (`correctChars === prompt.length`).
    - `buildWpmBuckets` produces monotonically ordered 1-second buckets with per-second error counts.
- [ ] **Step 2: Run tests to verify they fail**
  Run: `corepack pnpm --filter @typing-game/shared test`
  Expected: FAIL with missing module errors.
- [ ] **Step 3: Implement `metrics.ts`, `typing-engine.ts`, and re-export from `src/index.ts`**
  Keep both modules 100% pure (zero DOM/Node globals, timestamps injected via `event.timestampMs`) so Phase 3's Cloudflare Durable Objects can reuse `calculateMetrics` and word-lock validation directly.
- [ ] **Step 4: Run tests and typecheck**
  Run: `corepack pnpm --filter @typing-game/shared test && corepack pnpm typecheck`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git add packages/shared && git commit -m "feat(shared): implement Free-Flow & Strict Word Lock typing engine and WPM metrics"`

---

### Task 5: Client Storage, Web Audio Click, Theme Provider & App Shell (`apps/web`)

**Files:**
- Create: `apps/web/src/lib/storage.ts`
- Create: `apps/web/src/lib/sound.ts`
- Create: `apps/web/src/components/PreferencesProvider.tsx`
- Create: `apps/web/src/components/AppNav.tsx`
- Create: `apps/web/src/app/multiplayer/page.tsx`, `apps/web/src/app/leaderboard/page.tsx`
- Modify: `apps/web/src/app/globals.css`, `apps/web/src/app/layout.tsx`
- Test: `apps/web/src/lib/__tests__/storage.test.ts`, `apps/web/src/components/__tests__/PreferencesProvider.test.tsx`

**Interfaces:**
- Consumes: `VisualSettings`, `VisualSettingsSchema`, `LayoutConfig`, `LayoutConfigSchema`, `GuestIdentity`, `GuestIdentitySchema`, `THEMES`, `DEFAULT_VISUAL_SETTINGS`, `DEFAULT_LAYOUT_CONFIG` from `@typing-game/shared`
- Produces:
  - `loadGuestIdentity(): GuestIdentity`, `saveGuestDisplayName(name: string): GuestIdentity`
  - `loadVisualSettings(): VisualSettings`, `saveVisualSettings(settings: VisualSettings): void`
  - `loadLayoutConfig(): LayoutConfig`, `saveLayoutConfig(layout: LayoutConfig): void`
  - `playKeyClick(kind: 'normal' | 'error'): void`
  - `usePreferences()` hook returning `{ guest, updateGuestName, visual, updateVisual, layout, activeLayout, previewLayout, isPreviewingPro, startProPreview, updatePreviewLayout, cancelProPreview, selectFreePreset, plan }`

- [ ] **Step 1: Write failing storage & provider tests**
  - In `storage.test.ts` (**Review Focus #3**):
    - Initializes a valid UUIDv4 `guestId` and `Guest-XXXX` display name when `localStorage` is empty, and persists it across subsequent loads.
    - When `localStorage` contains malformed JSON (`"{bad json"`) or invalid schema values (`{ "theme": "nonexistent" }`), `loadVisualSettings()` and `loadLayoutConfig()` recover silently to `DEFAULT_VISUAL_SETTINGS` / `DEFAULT_LAYOUT_CONFIG` without throwing.
    - Valid updates round-trip cleanly.
  - In `PreferencesProvider.test.tsx`:
    - Applies `data-theme="obsidian"` by default and updates `document.documentElement.dataset.theme` when `updateVisual({ theme: 'nord' })` is called.
    - `startProPreview()` sets `isPreviewingPro = true` and `activeLayout` reflects preview edits without mutating saved `layout`; `cancelProPreview()` restores saved `layout`.
- [ ] **Step 2: Run web tests to verify they fail**
  Run: `corepack pnpm --filter @typing-game/web test`
  Expected: FAIL with missing modules.
- [ ] **Step 3: Implement `storage.ts`, `sound.ts`, `PreferencesProvider.tsx`, `AppNav.tsx`, theme CSS tokens, and placeholder routes**
  - Load `JetBrains_Mono`, `Fira_Code`, and `Inter` via `next/font/google` in `layout.tsx` and expose CSS variables (`--font-jetbrains-mono`, `--font-fira-code`, `--font-inter`).
  - Define `[data-theme="..."]` CSS custom properties in `globals.css` matching all 5 `THEMES` in `@typing-game/shared`.
  - Keep `AppNav` minimal and keyboard-friendly (links: Solo `/`, Multiplayer `/multiplayer`, Leaderboard `/leaderboard`, Settings `/settings`, plus subtle guest nickname pill).
  - Add clean, honest Phase 2 / Phase 3 preview placeholders at `/leaderboard` and `/multiplayer` so no nav link 404s.
- [ ] **Step 4: Run tests and typecheck**
  Run: `corepack pnpm --filter @typing-game/web test && corepack pnpm typecheck`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git add apps/web && git commit -m "feat(web): add resilient localStorage store, theme provider, Web Audio click, and app shell"`

---

### Task 6: Single Player Typing Arena & Live HUD (`apps/web`)

**Files:**
- Create: `apps/web/src/components/LiveHud.tsx`
- Create: `apps/web/src/components/TypingArena.tsx`
- Modify: `apps/web/src/app/page.tsx`
- Test: `apps/web/src/components/__tests__/TypingArena.test.tsx`

**Interfaces:**
- Consumes: `generatePrompt`, `createTypingState`, `applyKeystroke`, `recordPasteBlocked`, `calculateMetrics`, `buildWpmBuckets` from `@typing-game/shared`; `usePreferences` from `./PreferencesProvider`; `playKeyClick` from `../lib/sound`
- Produces:
  - `<LiveHud wpm={number} accuracyPercent={number} progressPercent={number} elapsedSec={number} showWpm={boolean} showAccuracy={boolean} density={LayoutConfig['hudDensity']} />`
  - `<TypingArena initialSeed?: number onComplete?: (result: CompletedSprint) => void />` (renders immediately on `/`)

- [ ] **Step 1: Write failing TypingArena component tests**
  In `TypingArena.test.tsx`:
  - Renders an `easy` 30-word prompt immediately on mount without requiring any click or login.
  - Typing the first character transitions from idle to active; typing through a typo and pressing `Space` advances in `free_flow` mode and highlights the erroneous character (`data-char-state="error"`).
  - **Review Focus #2:** Dispatching a `paste` event onto the typing input prevents default, does not insert text, and increments the tracked paste-blocked count; pressing `Shift`/`Control` does not count as an error.
  - **Review Focus #4:** Switching difficulty (`Easy` → `Medium` → `Hard`) mid-sprint resets elapsed time, progress, and typing state cleanly to `'idle'`; pressing `Tab` then `Enter` (or clicking Restart) generates a fresh prompt and resets state cleanly.
  - Honors `activeLayout.typingBoxWidth` (`narrow` / `standard` / `wide`) and `visual.caretStyle` (`bar` / `block` / `underline`).
- [ ] **Step 2: Run web tests to verify they fail**
  Run: `corepack pnpm --filter @typing-game/web test`
  Expected: FAIL with missing `TypingArena`.
- [ ] **Step 3: Implement `LiveHud.tsx`, `TypingArena.tsx`, and wire `apps/web/src/app/page.tsx`**
  - Use a hidden/accessible focused input (auto-focused on mount & click-anywhere-to-focus on the prompt area) so browser keyboard handling works smoothly on desktop & mobile without capturing global shortcuts unexpectedly.
  - Render per-character spans with smooth/instant caret positioning, subtle focus-loss indicator ("Click or press any key to focus"), clean difficulty pill switcher (`Easy | Medium | Hard`), and a `1000ms` interval while `status === 'running'` to update live WPM/elapsed seconds (always cleaned up in `useEffect` teardown!).
  - When `isPreviewingPro` (from `usePreferences()`) is true, show a subtle dismissible top banner (*"Previewing Pro Layout — Save in Settings or Exit Preview"*).
- [ ] **Step 4: Run tests and typecheck**
  Run: `corepack pnpm --filter @typing-game/web test && corepack pnpm typecheck`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git add apps/web && git commit -m "feat(web): build keyboard-first Single Player TypingArena and LiveHud"`

---

### Task 7: Post-Match Telemetry View & WPM Sparkline (`apps/web`)

**Files:**
- Create: `apps/web/src/components/WpmSparkline.tsx`
- Create: `apps/web/src/components/MatchResults.tsx`
- Modify: `apps/web/src/components/TypingArena.tsx` (render `MatchResults` when `status === 'finished'`)
- Test: `apps/web/src/components/__tests__/WpmSparkline.test.tsx`, `apps/web/src/components/__tests__/MatchResults.test.tsx`

**Interfaces:**
- Consumes: `CompletedSprint`, `WpmBucket`, `WordTiming`, `ComputedMetrics`, `TelemetrySummary`, `Difficulty` from `@typing-game/shared`
- Produces:
  - `<WpmSparkline buckets={WpmBucket[]} />`
  - `<MatchResults summary={CompletedSprint} onRestart={() => void} onChangeDifficulty={(d: Difficulty) => void} />`

- [ ] **Step 1: Write failing sparkline & results tests**
  - In `WpmSparkline.test.tsx` (**Review Focus #5**):
    - Renders valid SVG `<path>` with zero `NaN` or `Infinity` coordinates for: empty array `[]`, single bucket `[{ second: 1, wpm: 80, errors: 0 }]`, all-zero WPM buckets, and multi-second buckets with error dots.
  - In `MatchResults.test.tsx`:
    - Displays formatted Net WPM (`104.3`), Gross WPM, Accuracy (`98.5%`), Elapsed Time, top-3 slowest/hardest words, and non-blocking guest sign-in CTA.
    - When `accuracyBps < 8500`, displays clear `"Unranked (< 85% accuracy)"` badge.
    - Clicking **Next Sprint** (or pressing `Enter` when focused) invokes `onRestart`.
- [ ] **Step 2: Run web tests to verify they fail**
  Run: `corepack pnpm --filter @typing-game/web test`
  Expected: FAIL with missing components.
- [ ] **Step 3: Implement `WpmSparkline.tsx`, `MatchResults.tsx`, and wire completion transition in `TypingArena.tsx`**
  - Render clean SVG polyline + subtle area fill + red error marker dots + accessible `aria-label` summary.
  - In `TypingArena`, completing a sprint smoothly swaps the arena into `<MatchResults />` while preserving `Tab` + `Enter` instant restart.
- [ ] **Step 4: Run tests and typecheck**
  Run: `corepack pnpm --filter @typing-game/web test && corepack pnpm typecheck`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git add apps/web && git commit -m "feat(web): add post-match telemetry view and SVG WPM sparkline"`

---

### Task 8: Visual Settings & Pro Layout Customizer (with Live Preview Sandbox) (`apps/web`)

**Files:**
- Create: `apps/web/src/components/VisualSettingsPanel.tsx`
- Create: `apps/web/src/components/LayoutCustomizer.tsx`
- Create: `apps/web/src/app/settings/page.tsx`
- Test: `apps/web/src/components/__tests__/SettingsAndLayout.test.tsx`

**Interfaces:**
- Consumes: `THEMES`, `BUILT_IN_LAYOUT_PRESETS`, `DisplayNameSchema` from `@typing-game/shared`; `usePreferences` from `./PreferencesProvider`
- Produces:
  - `/settings` page housing `<VisualSettingsPanel />` (free settings + guest nickname editor) and `<LayoutCustomizer />` (2 free built-in presets + interactive Pro Layout Customizer with *"Preview Pro Layout"* sandbox and entitlement-gated *"Save Custom Layout"* modal).

- [ ] **Step 1: Write failing settings & Pro Layout Customizer tests**
  In `SettingsAndLayout.test.tsx`:
  - Selecting theme `"nord"`, font `"fira-code"`, size `"lg"`, and caret `"block"` updates preferences and persists to `localStorage`.
  - Editing guest nickname validates against `DisplayNameSchema` (shows inline error for invalid input `"x"`, saves valid input `"TurboTyper"`).
  - Free users can toggle between built-in `"minimal"` and `"arena"` presets immediately.
  - Clicking **"Preview Pro Layout"** enables all 5 custom layout controls (`raceTrackPosition`, `typingBoxWidth`, `sparklinePosition`, `rivalDisplay`, `hudDensity`) and renders live preview feedback without mutating saved `layout`.
  - Clicking **"Save Custom Layout"** while `plan === 'free'` does **not** persist custom layout as saved and opens the `"Pro Layout — Coming Soon"` entitlement modal; clicking **"Exit Preview"** restores the saved free preset cleanly.
- [ ] **Step 2: Run web tests to verify they fail**
  Run: `corepack pnpm --filter @typing-game/web test`
  Expected: FAIL with missing components.
- [ ] **Step 3: Implement `VisualSettingsPanel.tsx`, `LayoutCustomizer.tsx`, and `apps/web/src/app/settings/page.tsx`**
  - Include a live miniature visual wireframe preview inside `LayoutCustomizer` so users immediately see how `raceTrackPosition`, `typingBoxWidth`, `sparklinePosition`, `rivalDisplay`, and `hudDensity` change the arena, plus a link to jump straight back to `/` in Preview mode to type with their custom layout!
- [ ] **Step 4: Run full workspace verification (all tests + typecheck + production build)**
  Run: `corepack pnpm test && corepack pnpm typecheck && corepack pnpm build`
  Expected: All `@typing-game/shared` and `@typing-game/web` tests PASS, zero TypeScript errors, clean Next.js production build.
- [ ] **Step 5: Commit**
  `git add apps/web && git commit -m "feat(web): add Visual Settings panel and Pro Layout Customizer with preview sandbox"`

---

## Future Phases Roadmap (Planned Separately After Phase 1 Ships)

Each upcoming phase will receive its own dedicated plan document in `docs/superpowers/plans/` once the preceding phase is built and verified:

- **Phase 2 (`phase-2-auth-db-leaderboard.md`):** Neon PostgreSQL + Drizzle ORM (`users`, `user_preferences`, `user_stats`, bounded max-6-row `leaderboard_entries`, rolling-25 `recent_matches`), Better Auth (Google & GitHub OAuth), signed Single Player settlement (`/api/singleplayer/start`, `/api/singleplayer/finish`), Global Leaderboard (`/leaderboard`), Profile & Match History (`/profile`), server-enforced Pro layout entitlement (`/api/preferences`), GitHub Actions CI + Playwright E2E + Vercel deployment.
- **Phase 3 (`phase-3-realtime-multiplayer.md`):** `apps/realtime` Cloudflare Workers + Durable Objects (`RoomDO` with WebSocket Hibernation API + `LobbyDirectoryDO`), `/api/realtime/token` JWT bridge, `/api/internal/matches/settle` HMAC-SHA256 settlement, `/multiplayer` Quick Play + Public Lobby Browser + Private Room codes/links, `/room/[code]` live 8-player Strict Word Lock race UI + Pacer Bot, Durable Object actor tests + 2-tab Playwright E2E + Cloudflare Workers deployment.
- **Phase 4 (`phase-4-polish-and-adrs.md`):** `ARCHITECTURE.md` with ADRs & load benchmarks, `README.md` portfolio polish, and optional post-v1 hooks (Stripe Checkout/webhooks for `plan: 'pro'`, Multi-Round Escalating Series, Party Mutators, Upstash Redis `ZSET` leaderboard caching).
