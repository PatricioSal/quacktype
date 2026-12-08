# Community Bug Reporting via GitHub Issues — Design

## Intent & Why

Give players an obvious, distraction-free way to report bugs from anywhere in Typing Arena while routing reports straight into GitHub Issues (`PatricioSal/typing-game`). This lets the community track issues publicly and gives the maintainer automatic GitHub email notifications with zero extra infrastructure.

## Goals

- Add a subtle **Report a bug** link in the site-wide footer (`AppFooter.tsx`) so it is reachable on every page without cluttering the header or interrupting typing sprints.
- Open the link in a new tab (`target="_blank" rel="noopener noreferrer"`) so players do not lose their current session or typing state.
- Route directly to GitHub's structured Bug Report form (`<repo>/issues/new?template=bug_report.yml`) using `NEXT_PUBLIC_GITHUB_REPO_URL` with a default fallback of `https://github.com/PatricioSal/typing-game`.
- Add clean GitHub Issue Form templates under `.github/ISSUE_TEMPLATE/` (`bug_report.yml`, `feature_request.yml`, and `config.yml`) so incoming reports include consistent, actionable debugging details (area/page, what happened, steps to reproduce, browser/device).
- Cover the footer link with unit and E2E tests.

## Non-Goals & Anti-Goals

- No in-app feedback modal, backend `/api/feedback` endpoint, database table, or GitHub API tokens/secrets.
- No floating corner buttons or extra top-nav links that distract from the minimalist typing arena.

## Constraints

- The GitHub repository (`PatricioSal/typing-game`) must be **public** for non-collaborator players to submit issues, and the maintainer should keep the repo set to **Watch → All Activity** (or Issues) in GitHub notification settings to receive emails.

## Approaches Considered

1. **Direct GitHub Issues link + `.github/ISSUE_TEMPLATE/` forms (Chosen):** Zero backend, zero secrets, zero spam burden, public community visibility, and native GitHub email notifications. Trades off requiring reporters to have a GitHub account and keeping the repo public.
2. **In-app modal → pre-filled GitHub Issue URL + email fallback:** Auto-captures browser/theme context and gives non-GitHub users a `mailto:` path, but adds modal UI complexity.
3. **In-app modal → backend `/api/feedback` via GitHub API:** Works without a GitHub account or public repo, but requires a separate bot/GitHub App token (a personal token suppresses self-notifications) plus spam/rate-limit protection.

## Design Summary

- **Footer UI (`apps/web/src/components/AppFooter.tsx`):**
  - Keep the existing single-row footer layout.
  - Add an external **Report a bug** link alongside `Privacy Policy` and `Terms of Service` (updating the footer `<nav>` label from `Legal` to `Footer` for accuracy).
  - Resolve the repo URL from `process.env.NEXT_PUBLIC_GITHUB_REPO_URL` (trimmed, stripping any trailing slash), defaulting to `https://github.com/PatricioSal/typing-game`, and link to `${repoUrl}/issues/new?template=bug_report.yml`.
- **GitHub Issue Templates (`.github/ISSUE_TEMPLATE/`):**
  - `bug_report.yml`: structured GitHub Issue Form with labels `["bug"]`, fields for Page/Area dropdown (`Solo`, `Settings & Layout`, `Leaderboard`, `Profile`, `Sign in / Account`, `Multiplayer`, `Other`), Summary / What happened, Steps to reproduce, and Browser & Device.
  - `feature_request.yml`: lightweight idea form with labels `["enhancement"]` for players who navigate to `/issues/new/choose`.
  - `config.yml`: enables blank issues (`blank_issues_enabled: true`).
- **Verification:**
  - Unit test verifying `AppFooter` renders **Report a bug** with the expected `href`, `target="_blank"`, and `rel="noopener noreferrer"`.
  - E2E assertion in `apps/web/e2e/smoke.spec.ts` verifying the link is visible and properly configured on `/`.

## Left to the Builder

- Exact wording and placeholder copy inside `.github/ISSUE_TEMPLATE/*.yml`.
- Whether to document `NEXT_PUBLIC_GITHUB_REPO_URL` as an optional comment in `.env.example`.
