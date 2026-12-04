# Typing Game — Project Brief & Handoff

> **Temporary Name:** `typing-game`  
> **Primary Goal:** Build a polished, deployable real-time multiplayer + single-player competitive typing game that stands out on a software engineering resume (strong engineering depth, live playable demo, clean architecture, tests/CI, and documented trade-offs).  
> **Secondary Goal:** Keep it fun, genuinely usable with friends, and architected cleanly enough to optionally support monetization later.

---

## Core Features Requested

1. **Two Game Modes**
   - **Single Player:** Practice/timed mode where the user gets their WPM (and accuracy) through random prompts.
   - **Multiplayer:** Live competitive typing matches with a **maximum of 8 players** per match.
2. **Public & Private Servers/Rooms**
   - Public rooms/matchmaking and private rooms (e.g., join via room code/link).
3. **Difficulty Levels**
   - Ranges from simple random common words put together to real/actual text passages (punctuation, capitalization, quotes/paragraphs, etc.).
4. **Visual Settings**
   - User-configurable visual preferences (themes, typography, caret/progress display, etc.).
5. **Customizable Layout (Potential Paid Feature)**
   - Paid/premium access for custom layouts (monetization is not the primary goal, just a nice optional future goal).
6. **Global Leaderboard**
   - Competitive rankings across players.

---

## Technical Concerns & Questions to Address During Planning

1. **Multiplayer Backend — SpacetimeDB Limitations**
   - The user has used **SpacetimeDB** before and likes how fast it is for live multiplayer.
   - Evaluate SpacetimeDB's actual limitations (free tier/hosting limits, memory/storage model, web SDK, auth, historical leaderboard persistence, scaling) vs. alternatives, and whether SpacetimeDB alone or a hybrid setup makes the most sense.
2. **Leaderboard & Database Overflow**
   - How to keep score history and global leaderboards from bloating or overflowing the DB if many scores are recorded.
3. **Anti-Cheat / Hackers / Auto-Typers *(Much Later Concern)***
   - Acknowledged as a later-phase concern (scripts/AI auto-typers are easy to make), but note lightweight architectural foundations (e.g., server-authoritative timers/scoring, keystroke cadence hooks) without over-engineering MVP.
4. **Score Tracking & Scaling Up**
   - If the app unexpectedly gets a lot of users, how can the server and database scale up cleanly to keep up?

---

## Requested Workflow for the Next Agent

- Use **`/grill-me`** (interview the user one question at a time, giving a recommended answer for each, walking down the design tree until every decision is resolved).
- Use **`using-superpowers`** (`brainstorming` → design doc → `writing-plans`), **`graphify`** (when mapping architecture/codebase), and any other relevant skills on the machine.
- Deliver the **project outline, system architecture, and phased implementation plan** before writing implementation code.
