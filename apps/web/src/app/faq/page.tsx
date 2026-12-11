import type { Metadata } from "next";
import Link from "next/link";
import { PageBreadcrumbs, RelatedPages } from "@/components/RelatedPages";
import { getRequestCspNonce } from "@/lib/csp-nonce";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "FAQ — Real Opponents, Free Play & Privacy — QuackType",
  description:
    "Direct answers on whether QuackType multiplayer opponents are real people, how the Pacer Bot is labeled, free guest mode, and 13+ privacy.",
  path: "/faq",
});

const FAQ_ITEMS = [
  {
    question: "Are multiplayer races against real people?",
    answer:
      "Yes. Public Quick Play rooms and 6-character private invite lobbies run live 4-player races over WebSockets where every human opponent types the same prompt in real time. The Pacer Bot (50, 80, or 110 WPM) is the only automated opponent and is always labeled as a bot in the room.",
  },
  {
    question: "Is QuackType really free?",
    answer:
      "Yes. Both solo sprints (Easy, Medium, Hard) and 4-player multiplayer duck races are 100% free in your browser with zero ads and zero pay-to-win. The $5 Supporter Pack on the Support page is strictly optional cosmetics (custom themes, modular layouts, extra duck finishes, and sound packs).",
  },
  {
    question: "What does a free account add over guest mode?",
    answer:
      "Guest mode lets you type and race immediately with no account needed, keeping settings in browser localStorage. A free account (ages 13+, or 16+ in the EEA/UK) saves verified Personal Bests to the Global Leaderboard, stores your last 25 matches, unlocks mutual friends, and tracks your 150 WPM Cyber Duck unlock.",
  },
  {
    question: "What data do you store for ages 13+ accounts?",
    answer:
      "We store only your email/OAuth link, display name, WPM history, leaderboard entries, and duck/theme preferences — no ads and no data sold. You can hide your profile from public search or permanently delete your account anytime from your Profile page.",
  },
  {
    question: "How are ranked scores and anti-cheat verified?",
    answer:
      "Ranked solo sprints use HMAC-signed server tokens, paste blocking, Strict Word Lock accuracy (minimum 85.0% accuracy), and server-side cadence/WPM plausibility checks before posting to the Global Leaderboard.",
  },
  {
    question: "Who is QuackType not built for?",
    answer:
      "QuackType is built for individual WPM typists and friends racing live. It does not offer a school classroom portal, teacher management dashboard, or casual word-puzzle modes.",
  },
] as const;

const FAQ_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQ_ITEMS.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: item.answer,
    },
  })),
};

export default async function FaqPage() {
  const nonce = await getRequestCspNonce();

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10 sm:px-6">
      <script
        type="application/ld+json"
        nonce={nonce}
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(FAQ_JSON_LD),
        }}
      />

      <PageBreadcrumbs
        items={[{ label: "Home", href: "/" }, { label: "FAQ" }]}
      />

      <header className="space-y-2 border-b border-[var(--border)] pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">
          Frequently Asked Questions
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl">
          Honest answers about races, bots, free play, and privacy
        </h1>
        <p className="text-sm text-[var(--muted)]">
          Straight answers to the questions typing-race players ask before
          jumping into a lobby or creating an account.
        </p>
      </header>

      <div className="space-y-4">
        {FAQ_ITEMS.map((item) => (
          <section
            key={item.question}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5"
          >
            <h2 className="text-base font-semibold text-[var(--text)]">
              {item.question}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[var(--muted)] sm:text-sm">
              {item.answer}
            </p>
          </section>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-[var(--border)] pt-6 text-xs">
        <Link
          href="/"
          className="rounded-lg bg-[var(--accent)] px-4 py-2 font-semibold text-[var(--bg)] hover:opacity-90"
        >
          Start a Solo Sprint
        </Link>
        <Link
          href="/multiplayer"
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 font-medium text-[var(--text)] hover:border-[var(--accent)]/60 hover:text-[var(--accent)]"
        >
          Open Multiplayer Lobby
        </Link>
        <Link
          href="/privacy"
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 font-medium text-[var(--text)] hover:border-[var(--accent)]/60 hover:text-[var(--accent)]"
        >
          Privacy Policy
        </Link>
      </div>

      <RelatedPages
        links={[
          {
            href: "/pricing",
            title: "Guest vs Free Account Pricing",
            description:
              "Compare $0 guest sprints, free ranked accounts, and optional cosmetics.",
          },
          {
            href: "/leaderboard",
            title: "Global Leaderboard",
            description:
              "See verified Personal Bests across Easy, Medium, and Hard runs.",
          },
          {
            href: "/vs/typeracer",
            title: "QuackType vs TypeRacer",
            description:
              "Honest comparison on prompts, lobbies, ads, and pricing.",
          },
          {
            href: "/about",
            title: "About the Builder",
            description:
              "Meet Patricio (@PatricioSal) and see who QuackType is built for.",
          },
        ]}
      />
    </main>
  );
}
