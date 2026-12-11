import type { Metadata } from "next";
import Link from "next/link";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Terms of Service & Fair Play — QuackType",
  description:
    "Eligibility, fair play rules, display name conduct, intellectual property, and service terms for QuackType.",
  path: "/terms",
});

function getSupportEmail(): string {
  return (
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() ||
    "support@quacktype.com"
  );
}

export default function TermsPage() {
  const supportEmail = getSupportEmail();

  return (
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <article className="space-y-8">
        <header className="space-y-2 border-b border-[var(--border)] pb-6">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text)]">
            Terms of Service
          </h1>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            By using QuackType or creating an account, you agree to the
            following terms.
          </p>
        </header>

        <section className="space-y-2.5">
          <h2 className="text-base font-semibold text-[var(--text)]">
            1. Eligibility &amp; Age Requirements
          </h2>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            You must be at least 13 years old (or at least 16 years old in the
            EEA and UK, where required by local law) to create a QuackType
            account. Guest mode requires no account and stores visual settings
            only in your browser.
          </p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-semibold text-[var(--text)]">
            2. Fair Play &amp; Anti-Cheat
          </h2>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            Competitive leaderboards depend on honest human typing. You agree
            not to use automated scripts, keyboard macros, bots, clipboard paste
            circumvention, or tampered match submissions to inflate your scores
            or disrupt multiplayer rooms. We reserve the right to flag or remove
            suspicious scores and to restrict or suspend accounts that engage in
            cheating or abuse.
          </p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-semibold text-[var(--text)]">
            3. Display Names &amp; Conduct
          </h2>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            Display names are visible on public leaderboards and in multiplayer
            rooms. You may not use offensive, hateful, harassing, abusive, or
            impersonating display names. We may rename or remove accounts that
            violate these standards.
          </p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-semibold text-[var(--text)]">
            4. Content &amp; Intellectual Property
          </h2>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            The QuackType software, interface design, branding, and original
            curated typing passages belong to QuackType and its contributors.
            You may use the service for personal practice and competition, but
            may not scrape, redistribute, or exploit the platform in ways that
            harm service availability.
          </p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-semibold text-[var(--text)]">
            5. Optional Supporter Pack &amp; Creator Tips
          </h2>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            QuackType is free to play and offers no pay-to-win competitive
            advantages. Optional one-time Supporter Pack purchases and
            voluntary non-charitable creator tips are processed through Stripe and
            grant cosmetic customization perks and recognition badges tied to
            your account. Full refunds automatically revoke the associated
            supporter perks.
          </p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-semibold text-[var(--text)]">
            6. Service Availability, Disclaimer &amp; Account Deletion
          </h2>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            QuackType is provided on an &ldquo;as is&rdquo; and &ldquo;as
            available&rdquo; basis without warranties of uninterrupted uptime or
            error-free operation. You may stop using the service or permanently
            delete your account at any time from your{" "}
            <Link
              href="/profile"
              className="text-[var(--accent)] underline-offset-4 hover:underline"
            >
              Profile
            </Link>{" "}
            page. For details on how we handle data, see our{" "}
            <Link
              href="/privacy"
              className="text-[var(--accent)] underline-offset-4 hover:underline"
            >
              Privacy Policy
            </Link>
            .
          </p>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            Questions about these terms? Reach us at{" "}
            <a
              href={`mailto:${supportEmail}`}
              className="text-[var(--accent)] underline-offset-4 hover:underline"
            >
              {supportEmail}
            </a>
            .
          </p>
        </section>
      </article>
    </main>
  );
}
