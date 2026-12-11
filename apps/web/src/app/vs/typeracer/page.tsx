import type { Metadata } from "next";
import Link from "next/link";
import { PageBreadcrumbs, RelatedPages } from "@/components/RelatedPages";
import { getRequestCspNonce } from "@/lib/csp-nonce";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "QuackType vs TypeRacer — Fresh Prompts & Duck Races",
  description:
    "Honest comparison between QuackType and TypeRacer: randomized prompts vs memorized quote loops, 4-player duck races, Pacer Bot, and free browser play.",
  path: "/vs/typeracer",
});

const VS_ROWS = [
  {
    aspect: "Prompt style",
    quacktype:
      "Fresh randomized 30-word, 45-word, and passage sprints every run",
    typeracer: "Curated book/movie quotes (strong for quote fans, repeats over time)",
  },
  {
    aspect: "Multiplayer lobby",
    quacktype: "4-player live WebSocket duck races + 6-char private room codes",
    typeracer: "Large established public matchmaking pool + private tracks",
  },
  {
    aspect: "Practice bot",
    quacktype: "Clearly labeled Pacer Bot at 50, 80, or 110 WPM",
    typeracer: "Ghost/practice tracks",
  },
  {
    aspect: "Ads & clutter",
    quacktype: "Zero ads, distraction-free keyboard-first HUD",
    typeracer: "Ad-supported free experience unless upgrading to Core",
  },
  {
    aspect: "Optional cosmetics / upgrade",
    quacktype: "$5 one-time Supporter Pack (cosmetics only; core is $0)",
    typeracer: "TypeRacer Core subscription ($12/yr)",
  },
] as const;

const VS_TYPERACER_FAQ = [
  {
    question: "How is QuackType different from TypeRacer?",
    answer:
      "TypeRacer focuses on racing across recurring quotes with a large legacy player pool. QuackType pairs fresh randomized prompts (so you cannot memorize the same passage) with distraction-free solo sprints, 4-player duck races, a labeled Pacer Bot, and zero ads.",
  },
  {
    question: "Do I need an account to race friends on QuackType?",
    answer:
      "No. Both solo sprints and 4-player private lobbies work in guest mode with no account required. Creating a free account saves Personal Bests to the Global Leaderboard and unlocks mutual friends.",
  },
] as const;

const VS_TYPERACER_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: VS_TYPERACER_FAQ.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: item.answer,
    },
  })),
};

export default async function VsTypeRacerPage() {
  const nonce = await getRequestCspNonce();

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-4 py-10 sm:px-6">
      <script
        type="application/ld+json"
        nonce={nonce}
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(VS_TYPERACER_JSON_LD),
        }}
      />

      <PageBreadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "QuackType vs TypeRacer" },
        ]}
      />

      <header className="space-y-2 border-b border-[var(--border)] pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">
          Comparison · TypeRacer Alternative
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl">
          QuackType vs TypeRacer: fresh prompts vs quote races
        </h1>
        <p className="max-w-2xl text-sm text-[var(--muted)]">
          Looking for a TypeRacer alternative without ad clutter or repeating
          the same memorized quotes? Here is an honest look at where QuackType
          wins and where TypeRacer still wins.
        </p>
      </header>

      <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <table className="w-full min-w-[540px] text-left text-xs">
          <thead className="border-b border-[var(--border)] bg-[var(--surface-alt)]/60 text-[var(--muted)]">
            <tr>
              <th className="px-4 py-3 font-semibold">Category</th>
              <th className="px-4 py-3 font-semibold text-[var(--accent)]">
                QuackType
              </th>
              <th className="px-4 py-3 font-semibold">TypeRacer</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)] text-[var(--text)]">
            {VS_ROWS.map((row) => (
              <tr key={row.aspect}>
                <td className="px-4 py-3 font-medium">{row.aspect}</td>
                <td className="px-4 py-3">{row.quacktype}</td>
                <td className="px-4 py-3 text-[var(--muted)]">
                  {row.typeracer}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <section className="rounded-xl border border-[var(--accent)]/40 bg-[var(--surface)] p-5 text-xs leading-relaxed">
          <h2 className="text-base font-semibold text-[var(--text)]">
            Where QuackType wins
          </h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-4 text-[var(--muted)]">
            <li>
              <strong className="text-[var(--text)]">No quote fatigue:</strong>{" "}
              Seeded random sprints keep your raw typing speed honest instead of
              rewarding memorized passages.
            </li>
            <li>
              <strong className="text-[var(--text)]">
                Zero ads, instant start:
              </strong>{" "}
              The homepage is immediately playable with Strict Word Lock, live
              WPM/ACC/TIME, and a labeled Pacer Bot.
            </li>
            <li>
              <strong className="text-[var(--text)]">
                Duck Locker &amp; themes:
              </strong>{" "}
              5 free built-in themes and theme-independent duck cosmetics, plus
              the 150 WPM skill-unlocked Cyber Duck.
            </li>
          </ul>
        </section>

        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 text-xs leading-relaxed">
          <h2 className="text-base font-semibold text-[var(--text)]">
            Where TypeRacer still wins
          </h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-4 text-[var(--muted)]">
            <li>
              <strong className="text-[var(--text)]">
                Massive decade-old pool:
              </strong>{" "}
              TypeRacer has years of public queue liquidity across every skill
              tier at any hour.
            </li>
            <li>
              <strong className="text-[var(--text)]">
                Licensed quote archive:
              </strong>{" "}
              If you specifically love typing famous movie lines and book
              excerpts, TypeRacer&apos;s universe catalog is huge.
            </li>
          </ul>
        </section>
      </div>

      <section aria-labelledby="vs-tr-faq-heading" className="space-y-3">
        <h2
          id="vs-tr-faq-heading"
          className="text-lg font-semibold text-[var(--text)]"
        >
          Quick comparison FAQ
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {VS_TYPERACER_FAQ.map((item) => (
            <div
              key={item.question}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs"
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

      <div className="flex flex-wrap items-center gap-3 pt-2 text-xs">
        <Link
          href="/"
          className="rounded-lg bg-[var(--accent)] px-4 py-2 font-semibold text-[var(--bg)] hover:opacity-90"
        >
          Try a Free Solo Sprint
        </Link>
        <Link
          href="/multiplayer"
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 font-medium text-[var(--text)] hover:border-[var(--accent)]/60 hover:text-[var(--accent)]"
        >
          Race in 4-Player Lobby
        </Link>
      </div>

      <RelatedPages
        links={[
          {
            href: "/vs/nitro-type",
            title: "QuackType vs Nitro Type",
            description:
              "Compare ad-free duck racing with Nitro Type's classroom platform.",
          },
          {
            href: "/leaderboard",
            title: "Global Leaderboard",
            description:
              "View server-verified Personal Bests with 85%+ accuracy.",
          },
          {
            href: "/pricing",
            title: "Free Forever & $5 Pack",
            description:
              "See what is $0 in browser vs optional cosmetic perks.",
          },
          {
            href: "/faq",
            title: "Real Opponents FAQ",
            description:
              "How 4-player human matchmaking and the Pacer Bot work.",
          },
        ]}
      />
    </main>
  );
}
