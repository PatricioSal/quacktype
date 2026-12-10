<div align="center">
  <img src="apps/web/src/app/icon.svg" alt="QuackType logo" width="72" height="72" />
  <h1>QuackType</h1>
  <p>Keyboard-first typing sprints and 4-player live duck races at <a href="https://quacktype.com">quacktype.com</a>.</p>

  <p>
    <a href="https://quacktype.com"><img src="https://img.shields.io/badge/Play-quacktype.com-facc15?style=for-the-badge&labelColor=0f172a" alt="Play at quacktype.com" /></a>
    <a href="https://quacktype.com/support"><img src="https://img.shields.io/badge/Support_%26_Donate-Stripe-2dd4bf?style=for-the-badge&labelColor=0f172a" alt="Support and Donate" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-e2e8f0?style=for-the-badge&labelColor=0f172a" alt="MIT License" /></a>
  </p>

  <p>
    <a href="https://quacktype.com">Play Now</a> ·
    <a href="https://quacktype.com/multiplayer">Multiplayer</a> ·
    <a href="https://quacktype.com/leaderboard">Leaderboard</a> ·
    <a href="https://quacktype.com/support">Support &amp; Donate</a> ·
    <a href="https://github.com/PatricioSal/quacktype/issues/new/choose">Report a Bug</a>
  </p>
</div>

QuackType is a competitive typing game built around Strict Word Lock and 4-player WebSocket duck races on Cloudflare Durable Objects. You can jump straight into solo practice as a guest without an account, or sign in to save personal bests, climb global leaderboards, view player histories, and add friends.

## Features

| Area | What you get |
| --- | --- |
| **Solo sprints** | Easy (30 words), Medium (45 words), and Hard (passage) prompts with a live WPM and accuracy HUD, post-sprint WPM sparkline, and HMAC-signed server settlement for signed-in accounts. |
| **Live 4-player races** | Public matchmaking rooms and 6-character private invite codes backed by Cloudflare Durable Objects, with a 3-second countdown overlay, Web Audio beeps, persistent room navigation, and a Pacer Bot at 50, 80, or 110 WPM. |
| **Global leaderboards** | Verified sprints (minimum 85.0% accuracy) ranked across every difficulty and mode, complete with a top-3 podium and your pinned rank. |
| **Profiles & friends** | Public profiles at `/players/[userId]` show display name, duck look, join month, clean stats, personal bests, and up to 25 recent solo or public matches. Search by display name, add mutual friends at `/friends`, or switch your profile to private in Profile or Settings. |
| **Customization & audio** | 5 built-in themes, custom theme colors, theme-independent duck finishes and accessories, a skill-unlocked 150 WPM Cyber Duck, and 4 Web Audio keystroke sound packs (plus a hidden 15-click Quack pack). |

## Support & Donate

QuackType is 100% free to play forever with zero pay-to-win. Every gameplay mode, leaderboard slot, and the 150 WPM Cyber Duck unlock stay open to everyone.

If you want to help keep multiplayer servers running, you can send a voluntary tip ($1 to $500) or grab the $5 one-time Supporter Pack via Stripe on [quacktype.com/support](https://quacktype.com/support). Tips unlock the Donor badge and count toward the $5 Supporter Pack threshold, which unlocks custom page themes, extra duck finishes, frames, and race trails.

## Architecture

```mermaid
flowchart LR
  Browser["Browser (Next.js App)"] -->|"HTTPS / Auth / REST"| Web["Next.js 16 (Vercel)"]
  Web -->|"Drizzle ORM + Better Auth"| DB[("Neon Postgres")]
  Web -->|"Checkout + Webhooks"| Stripe["Stripe"]
  Browser <-->|"WebSocket (JWT)"| Worker["Cloudflare Workers (RoomDO + LobbyDirectoryDO)"]
  Worker -->|"HMAC-Signed Settlement"| Web
```

### Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 16, React 19, Tailwind CSS v4 |
| Database & ORM | Neon Postgres, Drizzle ORM |
| Authentication | Better Auth (email/password, GitHub, Google) |
| Realtime | Cloudflare Workers, Durable Objects, WebSockets |
| Payments | Stripe Checkout & signed webhooks |
| Testing | Vitest, Testing Library, PGlite, Playwright |

### Monorepo layout

| Path | Package | Purpose |
| --- | --- | --- |
| `apps/web` | `@typing-game/web` | Next.js 16 web app, API routes, Better Auth, Drizzle schema/migrations, Stripe billing, Vitest & Playwright suites |
| `apps/realtime` | `@typing-game/realtime` | Cloudflare Worker and Durable Objects (`RoomDO`, `LobbyDirectoryDO`) for 4-player live races |
| `packages/shared` | `@typing-game/shared` | Shared Zod DTOs, typing engine, prompt generator, PRNG, WPM metrics, and HMAC/JWT crypto helpers |
| `docs` | None | Design specs, implementation plans, admin DB notes, and marketing assets |

## Privacy and security

Guest preferences stay in browser `localStorage` and write nothing to Postgres. Signed-in public profiles and friend lists query strict non-PII column allowlists: email addresses, raw OAuth names, OAuth avatar URLs, subscription plans, roles, private room matches, flagged runs, and keystroke telemetry are never returned publicly. Endpoints enforce per-request CSP nonces, same-origin checks on mutating routes, Postgres-backed rate limits, uniform `404 PLAYER_NOT_FOUND` anti-enumeration responses, and cascading account deletion from `/profile`.

## License

Released under the [MIT License](LICENSE).
