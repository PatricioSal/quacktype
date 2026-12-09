# QuackType — Brand & Visual Direction Brief

> **Document Purpose:** Visual & messaging handoff for marketing, landing page, social, and community launch assets.  
> **Note on Assets:** All mockups in `./assets/` share one unified **QuackType** design system — the Concept A keycap-duck mark, Obsidian dark UI tokens, and a single modular 2D duck character style across every screen.

---

## 1. Brand Overview & Positioning

**QuackType** is a fast, keyboard-first competitive typing game combining distraction-free solo practice with live 4-player races.

- **Audience:** Competitive typists, mechanical-keyboard enthusiasts, software developers, and friend groups looking for quick head-to-head browser races.
- **Positioning:** The clean speed and focus of Monkeytype paired with real-time 4-player duck sprints, Pacer Bot solo practice, and personal duck cosmetics.
- **Tone:** Crisp, playful without clutter, confident, and built for speed. Let the duck personality live in the keycap mark, racers, and Locker cosmetics while keeping the typing surface clean and legible.

---

## 2. Approved Brand Identity (Concept A — Selected)

**Selected Direction:** **Concept A (Minimal Geometric Keycap Duck + `QuackType|`)** is the primary brand identity across navigation, favicons, and product UI.

![Concept A — Approved Brand Lockup](./assets/01-logo-concept-a-selected.jpg)

### Brand Tokens & Typography

| Element | Value / Spec | Usage |
| --- | --- | --- |
| **Primary Mark** | Geometric keycap outline with duck silhouette & golden bill + `QuackType\|` | App navbar, favicon, light/dark headers, docs |
| **Background (Obsidian Dark)** | `#0b0d11` | Default dark UI canvas & hero marketing backgrounds |
| **Surface / Card** | `#12161d` (border `#262f3f`) | Cards, leaderboards, settings panels |
| **Primary Accent (Duck Gold)** | `#facc15` | Bill accent, active caret, primary CTAs, #1 highlights |
| **Secondary Accent (Pond Teal)** | `#2dd4bf` | Accuracy highlights, rival lane accents |
| **App Themes Supported** | `Obsidian Dark`, `Paper Light`, `Nord`, `Terminal Green`, `Warm Sand` | User-selectable page appearance |
| **Typing Fonts** | `JetBrains Mono`, `Fira Code`, `Inter` | Passage text & telemetry stats |

### Modular Duck Character Spec (Consistent Across Every Screen)

Every player duck in QuackType uses one **2D flat-shaded 3/4-profile vector base** (clean dark outline, orange bill, customizable finish + accessory) so your avatar looks identical in your profile badge, on the race track, in lobbies, on podiums, and on the global leaderboard:

- **Finish / Color Slots:** `Mallard Teal`, `Classic Gold`, `Midnight Onyx`, `Coral`, `Sakura Pink` (+ `Cyber Duck` unlock/bot variant)
- **Accessory Slots:** `None`, `Shades`, `Crown`, `Headphones`, `Beanie`, `Wizard Hat`
- **Canonical Cast Used Across These Mockups:**
  - **`You` (`patos_dev`):** Mallard Teal + Shades
  - **`apex_quack`:** Classic Gold + Crown
  - **`onyx_keys`:** Midnight Onyx + Headphones
  - **`fast_beak`:** Coral + Beanie
  - **`Pacer Bot`:** Cyber Duck (100 WPM bot pacer)

<details>
<summary>Archived Reference: Concept B (Playful Mascot — Optional Promo Only)</summary>

Concept B was explored and passed over as the core app identity in favor of Concept A's cleaner product look. Keep only as an informal reference if an illustrated Discord/sticker badge is ever needed later.

![Concept B — Archived Mascot Reference](./assets/02-logo-concept-b-reference.jpg)

</details>

---

## 3. Product Visual Walkthrough

### Solo Typing Arena
Zero-clutter centered typing canvas: difficulty pills (`Easy`, `Medium`, `Hard`, `Passages`), live `WPM / ACC / TIME` HUD, `Tab + Enter` instant restart, and your customized duck gliding along the slim progress track above the text.

![Solo Typing Arena](./assets/03-solo-typing-arena.jpg)

---

### Live Multiplayer Race (Two Layout Modes)

QuackType supports customizable HUD and race-track layouts so players can pick what fits their monitor and focus style:

1. **Primary Widescreen Split (`raceTrackPosition: "right"`):** Gives ~68% width to the typing passage with a shared bottom 4-duck sprint rail and a live ranked leaderboard sidebar on the right (`4 / 4 Racers`).
   ![Multiplayer Widescreen Split Layout](./assets/04-multiplayer-split-primary.jpg)

2. **Alternate Top Telemetry Track (`raceTrackPosition: "top"`):** Traditional top-to-bottom layout with 4 flat horizontal progress lanes (`25% / 50% / 75% / Finish` ticks) and inline color-coded rival cursor tags directly inside the text.
   ![Multiplayer Horizontal Telemetry Layout](./assets/05-multiplayer-telemetry-alt.jpg)

---

### Pre-Race Waiting Room & Pacer Bot
Private rooms support one-click invite links (`#QUACK4`), host difficulty selection, and an optional **Pacer Bot** (`80 / 100 / 120 WPM`) so players can race immediately even before a full lobby fills up.

![Pre-Race Waiting Room and Pacer Bot](./assets/06-multiplayer-waiting-room.jpg)

---

### Post-Race Podium & WPM Sparkline
End-of-race summary built on the same clean Obsidian geometry: top-3 placements, per-second WPM sparkline, accuracy/error breakdown, Duck Locker quick preview, and one-click `Rematch` or `Find New Match`.

![Post-Race Podium and WPM Sparkline](./assets/07-post-race-podium.jpg)

---

### Global Leaderboard
Filterable across `Solo` / `Multiplayer` and all four difficulty tiers, pairing a top-3 spotlight row with ranked standings and a pinned `"Your Rank"` row.

![Global Leaderboard](./assets/08-global-leaderboard.jpg)

---

### Player Profile & Duck Locker
Career summary (`Best WPM`, `Avg WPM`, `Accuracy`, `Wins`), personal bests by difficulty, recent match status (`Ranked` vs. `Unranked`), and the **Duck Locker** cosmetic showcase.

![Player Profile and Duck Locker](./assets/09-profile-duck-locker.jpg)

---

## 4. Key Feature Hook: Theme-Independent Duck Identity

A core visual rule in QuackType: **your page theme never alters how your duck looks.**

- **Page Theme** (`Obsidian Dark`, `Paper Light`, `Nord`, `Terminal Green`, `Warm Sand`) changes only UI backgrounds, text, borders, and caret styling.
- **My Duck** (finish/color, accessory, and race trail) is customized independently in Settings and stays identical across every theme and every lobby.

### Settings Screen (In-App Control)
Clean two-column separation between **Page Appearance** (left) and **My Duck (Theme-Independent)** (right).

![Settings — Page Appearance vs My Duck](./assets/10-settings-page-vs-duck.jpg)

### Campaign Showcase Graphic (Landing Page & Social Only)
The graphic below is a **marketing/landing-page demonstration asset** (not an in-app Settings widget) designed to prove at a glance that a player's custom duck keeps its exact colors across dark, light, and terminal themes.

![Campaign Graphic — Your Duck Never Changes With Page Theme](./assets/11-campaign-theme-independence.jpg)

---

## 5. Messaging Angles & Copy Hooks

1. **Zero-Friction Friend Races**
   - *Hook:* "Send a 6-character code, click `Copy Invite Link`, and race up to 4 players in seconds — or turn on the Pacer Bot to warm up solo."
   - *Visuals:* `06-multiplayer-waiting-room.jpg`, `04-multiplayer-split-primary.jpg`
2. **Built for Focus, Not Clutter**
   - *Hook:* "Clean monospace passages, instant `Tab + Enter` restarts, and customizable layouts that let you put the race track on the right, on top, or inline-only."
   - *Visuals:* `03-solo-typing-arena.jpg`, `04-multiplayer-split-primary.jpg`, `05-multiplayer-telemetry-alt.jpg`
3. **Your Duck, Any Theme**
   - *Hook:* "Switch between Obsidian Dark, Paper Light, Nord, Terminal Green, and Warm Sand without ever washing out your custom duck."
   - *Visuals:* `11-campaign-theme-independence.jpg`, `10-settings-page-vs-duck.jpg`, `09-profile-duck-locker.jpg`
4. **Competitive Proof**
   - *Hook:* "Verified ranked sprints, live rival cursors, post-race WPM sparklines, and a Global Leaderboard split by mode and difficulty."
   - *Visuals:* `08-global-leaderboard.jpg`, `07-post-race-podium.jpg`

---

## 6. Asset Inventory

| File | Subject | Status | Best Marketing Use |
| --- | --- | --- | --- |
| `01-logo-concept-a-selected.jpg` | Concept A Keycap Duck Logo | **Selected** | Brand header, favicon guide, press kit |
| `02-logo-concept-b-reference.jpg` | Concept B Mascot Logo | Archived Reference | Optional social sticker reference only |
| `03-solo-typing-arena.jpg` | Solo Typing Arena | Core Screen | Landing page Solo section |
| `04-multiplayer-split-primary.jpg` | Multiplayer Widescreen Split | **Primary Layout** | Hero multiplayer screenshot / Product Hunt |
| `05-multiplayer-telemetry-alt.jpg` | Multiplayer Top Telemetry | Alternate Layout | Layout customization feature callout |
| `06-multiplayer-waiting-room.jpg` | Waiting Room & Pacer Bot | Core Screen | "Play with friends or Pacer Bot" callout |
| `07-post-race-podium.jpg` | Post-Race Podium & Sparkline | Core Screen | Social share / stats & progression |
| `08-global-leaderboard.jpg` | Global Leaderboard | Core Screen | Competitive / ranked mode section |
| `09-profile-duck-locker.jpg` | Profile & Duck Locker | Core Screen | Progression & cosmetics teaser |
| `10-settings-page-vs-duck.jpg` | Settings (Theme vs. Duck) | Core Screen | Customization walkthrough |
| `11-campaign-theme-independence.jpg` | 3-Theme Duck Proof Board | **Campaign Graphic** | Landing page / X / Reddit feature card |
