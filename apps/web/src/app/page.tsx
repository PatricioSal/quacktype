import type { Metadata } from "next";
import Link from "next/link";
import { SHARED_VERSION } from "@typing-game/shared";
import { LiveActivityStrip } from "@/components/LiveActivityStrip";
import { PlayerTestimonials } from "@/components/PlayerTestimonials";
import { TypingArena } from "@/components/TypingArena";
import { getRequestCspNonce } from "@/lib/csp-nonce";
import { getHomepageActivitySnapshot } from "@/lib/homepage-activity";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "QuackType — Free WPM Typing Game & Live Duck Races",
  description:
    "QuackType is a free browser typing game for 30-word solo WPM sprints and live 4-player duck races, with no account needed.",
  path: "/",
});

const HOMEPAGE_FAQ = [
  {
    question: "Are multiplayer races against real people?",
    answer:
      "Yes. Public matchmaking rooms and 6-character private lobbies are real-time 4-player races over WebSockets. The Pacer Bot (50, 80, or 110 WPM) is the only automated racer and is always clearly labeled as a bot.",
  },
  {
    question: "Is it free to play without an account?",
    answer:
      "Yes. Both solo sprints and multiplayer duck races are free in your browser with no signup wall. Guest mode needs no account and keeps your settings locally.",
  },
  {
    question: "What data do you store for ages 13+ accounts?",
    answer:
      "We store only your email/OAuth link, display name, WPM history, and duck settings — no ads, no data sold. You can hide your public profile or delete your account anytime.",
  },
] as const;

const HOMEPAGE_FAQ_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: HOMEPAGE_FAQ.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: item.answer,
    },
  })),
};

export default async function HomePage() {
  const [activity, nonce] = await Promise.all([
    getHomepageActivitySnapshot(),
    getRequestCspNonce(),
  ]);

  return (
    <main className="mx-auto flex w-full flex-1 flex-col items-center px-4 py-8 sm:px-6 sm:py-10">
      <script
        type="application/ld+json"
        nonce={nonce}
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(HOMEPAGE_FAQ_JSON_LD),
        }}
      />

      <header className="mb-6 w-full max-w-4xl space-y-2 text-center">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl">
          QuackType: race your WPM against real people
        </h1>
        <p className="mx-auto max-w-2xl text-sm text-[var(--muted)]">
          QuackType is a free browser typing game for 30-word solo WPM sprints
          and live 4-player duck races. Start typing immediately with no account
          needed.
        </p>
        <p className="text-xs text-[var(--muted)]">
          Every sprint uses fresh randomized words so you never loop memorized
          quotes. Guest mode stays free in your browser.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-0.5 text-xs text-[var(--muted)]">
          <span>Start typing below, or:</span>
          <Link
            href="/multiplayer"
            className="font-medium text-[var(--accent)] underline-offset-2 hover:underline"
          >
            See live duck races
          </Link>
          <span aria-hidden="true">·</span>
          <Link
            href="/leaderboard"
            className="font-medium text-[var(--text)] underline-offset-2 hover:text-[var(--accent)] hover:underline"
          >
            Global leaderboard
          </Link>
          <span aria-hidden="true">·</span>
          <Link
            href="/pricing"
            className="font-medium text-[var(--text)] underline-offset-2 hover:text-[var(--accent)] hover:underline"
          >
            What&apos;s free &amp; accounts
          </Link>
        </div>
      </header>

      <TypingArena />

      <LiveActivityStrip snapshot={activity} />

      <section
        aria-labelledby="multiplayer-race-heading"
        className="mt-10 w-full max-w-4xl rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6"
      >
        <div className="grid items-center gap-6 lg:grid-cols-[1.05fr_1.15fr]">
          <div className="space-y-3">
            <h2
              id="multiplayer-race-heading"
              className="text-lg font-bold tracking-tight text-[var(--text)] sm:text-xl"
            >
              Live 4-player duck races &amp; Pacer Bot
            </h2>
            <p className="text-sm text-[var(--muted)]">
              Race live 4-player duck races or take on the Pacer Bot — unlock
              duck cosmetics as you go.
            </p>
            <ul className="space-y-1.5 text-xs text-[var(--muted)]">
              <li>
                <strong className="font-medium text-[var(--text)]">
                  Race friends or live opponents:
                </strong>{" "}
                Join public rooms via Quick Play or share a 6-character private
                lobby code with instant rematch.
              </li>
              <li>
                <strong className="font-medium text-[var(--text)]">
                  Beat solo plateaus:
                </strong>{" "}
                Pace yourself against the clearly labeled Pacer Bot (50, 80, or
                110 WPM) when practicing before a ranked run.
              </li>
              <li>
                <strong className="font-medium text-[var(--text)]">
                  Duck Locker &amp; Personal Bests:
                </strong>{" "}
                Customize theme-independent ducks in Settings and unlock the
                150 WPM Cyber Duck strictly through skill.
              </li>
            </ul>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/multiplayer"
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Race now
              </Link>
              <Link
                href="/settings"
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Customize your duck
              </Link>
              <Link
                href="/friends"
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Race with friends
              </Link>
            </div>
          </div>

          <div>
            <img
              src="/images/duck-race-preview.svg"
              alt="4-player duck race track showing four customized ducks racing toward the finish line alongside live WPM scores, a labeled Pacer Bot lane, and a 112 WPM Personal Best result"
              width={720}
              height={230}
              className="h-auto w-full rounded-xl border border-[var(--border)] bg-[#0b0d11]"
            />
          </div>
        </div>
      </section>

      <section
        aria-labelledby="free-model-heading"
        className="mt-10 w-full max-w-4xl space-y-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="free-model-heading"
            className="text-lg font-semibold tracking-tight text-[var(--text)]"
          >
            Free to play — no signup wall, no pay-to-win
          </h2>
          <Link
            href="/pricing"
            className="text-xs font-medium text-[var(--accent)] underline-offset-2 hover:underline"
          >
            Compare Guest vs Free Account →
          </Link>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <p className="text-xs font-semibold text-[var(--text)]">
              Guest Mode · <span className="text-[var(--accent)]">$0</span>
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">
              Play Easy, Medium, and Hard solo sprints or join 4-player duck
              races immediately with no account needed. Preferences stay in local
              browser storage.
            </p>
          </div>
          <div className="rounded-xl border border-[var(--accent)]/40 bg-[var(--surface)] p-4">
            <p className="text-xs font-semibold text-[var(--text)]">
              Free Account · <span className="text-[var(--accent)]">$0</span>
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">
              Save verified Personal Bests on the Global Leaderboard, keep a
              25-match history, add mutual friends, and unlock the 150 WPM Cyber
              Duck.
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <p className="text-xs font-semibold text-[var(--text)]">
              Optional Supporter Pack ·{" "}
              <span className="text-[var(--accent)]">$5 once</span>
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">
              Cosmetic-only unlock (custom themes, modular layouts, extra duck
              finishes, and sound packs) — never required to compete or rank.{" "}
              <Link
                href="/support"
                className="text-[var(--accent)] underline-offset-2 hover:underline"
              >
                View Supporter Pack perks
              </Link>
              .
            </p>
          </div>
        </div>

        <p className="text-xs text-[var(--muted)]">
          <strong className="font-medium text-[var(--text)]">
            Who this is for:
          </strong>{" "}
          Solo WPM typists and friends racing live in the browser (accounts for
          ages 13+). Not a classroom teacher portal or casual word-puzzle game.
        </p>
      </section>

      <PlayerTestimonials />

      <section
        aria-labelledby="homepage-faq-heading"
        className="mt-10 w-full max-w-4xl space-y-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="homepage-faq-heading"
            className="text-lg font-semibold tracking-tight text-[var(--text)]"
          >
            Quick answers before you race
          </h2>
          <Link
            href="/faq"
            className="text-xs font-medium text-[var(--accent)] underline-offset-2 hover:underline"
          >
            Read the full FAQ →
          </Link>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {HOMEPAGE_FAQ.map((item) => (
            <div
              key={item.question}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)]/80 p-4 text-xs"
            >
              <h3 className="font-semibold text-[var(--text)]">
                {item.question}
              </h3>
              <p className="mt-1.5 leading-relaxed text-[var(--muted)]">
                {item.answer}
              </p>
            </div>
          ))}
        </div>
      </section>

      <footer className="mt-10 text-center text-xs text-[var(--muted)]">
        Solo Passage Sprint · Competitive Typing &amp; Duck Races · v
        {SHARED_VERSION}
      </footer>
    </main>
  );
}
