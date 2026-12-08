# Community Bug Reporting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a site-wide **Report a bug** link in the footer pointing directly to structured GitHub Issue Forms on `PatricioSal/typing-game`.

**Architecture:** `AppFooter` renders an external link built from `NEXT_PUBLIC_GITHUB_REPO_URL` (defaulting to `https://github.com/PatricioSal/typing-game`) pointing to `/issues/new?template=bug_report.yml` with safe new-tab attributes. GitHub Issue Form YAML files live under `.github/ISSUE_TEMPLATE/` so community reports arrive consistently structured and labeled.

**Tech Stack:** Next.js App Router, React, Tailwind CSS, Vitest + Testing Library, Playwright, GitHub Issue Forms YAML.

**Spec:** `docs/superpowers/specs/2026-12-06-bug-reporting-design.md`

## Global Constraints

- Default repository URL is `https://github.com/PatricioSal/typing-game`, overridable via `NEXT_PUBLIC_GITHUB_REPO_URL`.
- External footer link must use `target="_blank"` and `rel="noopener noreferrer"`.
- Keep the minimalist single-row footer layout; no modals, backend endpoints, or secrets.

## Review Focus

- Trailing slashes or whitespace in `NEXT_PUBLIC_GITHUB_REPO_URL` must be trimmed so the generated link never produces `//issues/new`.
- Blank or whitespace-only `NEXT_PUBLIC_GITHUB_REPO_URL` must fall back cleanly to `https://github.com/PatricioSal/typing-game`.
- Non-http(s) values in `NEXT_PUBLIC_GITHUB_REPO_URL` (e.g. `javascript:`) must fall back to the default GitHub repo URL rather than emitting an unsafe `href`.

---

### Task 1: Add GitHub Issue Form Templates

**Files:**
- Create: `.github/ISSUE_TEMPLATE/bug_report.yml`
- Create: `.github/ISSUE_TEMPLATE/feature_request.yml`
- Create: `.github/ISSUE_TEMPLATE/config.yml`
- Modify: `.env.example`

**Interfaces:**
- Produces: GitHub Issue template filename `bug_report.yml` referenced by `AppFooter`'s `?template=bug_report.yml` query string.

- [ ] **Step 1: Create `.github/ISSUE_TEMPLATE/bug_report.yml`, `feature_request.yml`, and `config.yml`**
  - `bug_report.yml`: `name: Bug Report`, `labels: ["bug"]`, fields for Page/Area dropdown (`Solo`, `Settings & Layout`, `Leaderboard`, `Profile`, `Sign in / Account`, `Multiplayer`, `Other`), What happened (`textarea`, required), Steps to reproduce (`textarea`, optional), Browser & device (`input`, optional).
  - `feature_request.yml`: `name: Feature Request`, `labels: ["enhancement"]`, fields for Idea (`textarea`, required) and Why it helps (`textarea`, optional).
  - `config.yml`: `blank_issues_enabled: true`.
- [ ] **Step 2: Document optional `NEXT_PUBLIC_GITHUB_REPO_URL` in `.env.example`**
- [ ] **Step 3: Verify YAML syntax and template filenames exist**

---

### Task 2: Add Report a bug Link to `AppFooter` with Tests

**Files:**
- Modify: `apps/web/src/components/AppFooter.tsx`
- Create: `apps/web/src/components/__tests__/AppFooter.test.tsx`
- Modify: `apps/web/e2e/smoke.spec.ts`

**Interfaces:**
- Consumes: `bug_report.yml` filename from Task 1.
- Produces: `getBugReportUrl(rawRepoUrl?: string): string` helper and updated `AppFooter` component.

- [ ] **Step 1: Write failing unit tests in `apps/web/src/components/__tests__/AppFooter.test.tsx`**
  - Renders `Report a bug` link alongside `Privacy Policy` and `Terms of Service` with default `https://github.com/PatricioSal/typing-game/issues/new?template=bug_report.yml`, `target="_blank"`, and `rel="noopener noreferrer"`.
  - `getBugReportUrl` trims whitespace and trailing slashes, falls back on empty strings, and rejects non-`http(s)` protocols.
- [ ] **Step 2: Run Vitest on `AppFooter.test.tsx` to verify failure**
- [ ] **Step 3: Implement `getBugReportUrl` and add `Report a bug` link in `apps/web/src/components/AppFooter.tsx`**
- [ ] **Step 4: Extend `apps/web/e2e/smoke.spec.ts` Test #5 to verify the footer `Report a bug` link attributes on `/`**
- [ ] **Step 5: Run full Vitest suite, `tsc --noEmit`, `next build`, and Playwright E2E suite**
