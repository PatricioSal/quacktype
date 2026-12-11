import type { Metadata } from "next";
import Link from "next/link";
import { PageBreadcrumbs, RelatedPages } from "@/components/RelatedPages";
import { getRequestCspNonce } from "@/lib/csp-nonce";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "QuackType vs Nitro Type — Ad-Free Duck Typing Races",
  description:
    "Honest comparison between QuackType and Nitro Type: clean keyboard-first sprints, ad-free 4-player duck races, classroom vs indie focus, and pricing.",
  path: "/vs/nitro-type",
});

const VS_ROWS = [
  {
    aspect: "Primary audience",
    quacktype: "Solo WPM typists & friends racing live (ages 13+)",
    nitrotype: "K-12 schools, classrooms, and student leagues",
  },
  {
    aspect: "Cosmetic upgrade price",
    quacktype: "Optional $5 one-time Supporter Pack (or free 150 WPM Cyber Duck)",
    nitrotype: "Nitro Type Gold ($2.99/mo) + in-game shop currency",
  },
  {
    aspect: "Interface & ads",
    quacktype: "Clean keyboard-first HUD, zero ads, instant solo start",
    nitrotype: "Gamified car garage with ads on free accounts",
  },
  {
    aspect: "Private friend races",
    quacktype: "6-character invite codes + instant rematch, no account needed",
    nitrotype: "Account-based friend races",
  },
  {
    aspect: "School teacher portal",
    quacktype: "Not included (built for individual typists & friends)",
    nitrotype: "Full Teacher Portal & class assignments",
  },
] as const;

const VS_NITRO_FAQ = [
  {
    question: "Is QuackType a Nitro Type alternative for adults and teens 13+?",
    answer:
      "Yes. If you like the collect-and-race loop of Nitro Type (custom ducks instead of cars) without ads, monthly Gold subscriptions, or school-focused bloat, QuackType is built for clean, fast browser sprints and 4-player lobbies.",
  },
  {
    question: "Does QuackType support classroom rosters or teacher dashboards?",
    answer:
      "No. Nitro Type is the category leader for schools and teachers. QuackType focuses strictly on solo WPM typists and friends racing live (accounts require ages 13+, or 16+ in the EEA/UK).",
  },
] as const;

const VS_NITRO_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: VS_NITRO_FAQ.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: item.answer,
    },
  })),
};

export default async function VsNitroTypePage() {
  const nonce = await getRequestCspNonce();

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-4 py-10 sm:px-6">
      <script
        type="application/ld+json"
        nonce={nonce}
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(VS_NITRO_JSON_LD),
        }}
      />

      <PageBreadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "QuackType vs Nitro Type" },
        ]}
      />

      <header className="space-y-2 border-b border-[var(--border)] pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">
          Comparison · Nitro Type Alternative
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl">
          QuackType vs Nitro Type: clean duck races vs classroom scale
        </h1>
        <p className="max-w-2xl text-sm text-[var(--muted)]">
          Nitro Type is the benchmark for classroom typing leagues. QuackType
          takes the collect-and-race loop into a distraction-free, ad-free
          browser racer for solo typists and friends.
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
              <th className="px-4 py-3 font-semibold">Nitro Type</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)] text-[var(--text)]">
            {VS_ROWS.map((row) => (
              <tr key={row.aspect}>
                <td className="px-4 py-3 font-medium">{row.aspect}</td>
                <td className="px-4 py-3">{row.quacktype}</td>
                <td className="px-4 py-3 text-[var(--muted)]">
                  {row.nitrotype}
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
              <strong className="text-[var(--text)]">
                Minimalist WPM focus:
              </strong>{" "}
              Zero ads, zero popups, and Monkeytype-inspired themes paired with
              live 4-player duck races.
            </li>
            <li>
              <strong className="text-[var(--text)]">
                No subscription or signup wall:
              </strong>{" "}
              Guest mode needs no account; the optional Supporter Pack is $5
              once instead of $2.99/month.
            </li>
            <li>
              <strong className="text-[var(--text)]">
                Skill-unlocked Cyber Duck:
              </strong>{" "}
              Hit 150+ WPM on a ranked run to earn the Cyber Duck finish without
              paying a cent.
            </li>
          </ul>
        </section>

        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 text-xs leading-relaxed">
          <h2 className="text-base font-semibold text-[var(--text)]">
            Where Nitro Type still wins
          </h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-4 text-[var(--muted)]">
            <li>
              <strong className="text-[var(--text)]">
                Classrooms &amp; teachers:
              </strong>{" "}
              Nitro Type includes a full Teacher Portal, student management, and
              school-district compliance tools.
            </li>
            <li>
              <strong className="text-[var(--text)]">
                Massive matchmaking &amp; seasons:
              </strong>{" "}
              Millions of monthly races and seasonal live-ops events mean
              instant full-grid queues around the clock.
            </li>
          </ul>
        </section>
      </div>

      <section aria-labelledby="vs-nt-faq-heading" className="space-y-3">
        <h2
          id="vs-nt-faq-heading"
          className="text-lg font-semibold text-[var(--text)]"
        >
          Quick comparison FAQ
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {VS_NITRO_FAQ.map((item) => (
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
          Start a Solo Sprint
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
            href: "/vs/typeracer",
            title: "QuackType vs TypeRacer",
            description:
              "Compare randomized word sprints against quote-based races.",
          },
          {
            href: "/settings",
            title: "Duck Locker & Themes",
            description:
              "Customize your duck finish, trail, and 5 free typing themes.",
          },
          {
            href: "/pricing",
            title: "Compare $0 vs $5 Once",
            description:
              "See how QuackType stays ad-free with zero monthly subscriptions.",
          },
          {
            href: "/about",
            title: "Who QuackType Is For",
            description:
              "Read the builder story and scope for solo typists and friends.",
          },
        ]}
      />
    </main>
  );
}
