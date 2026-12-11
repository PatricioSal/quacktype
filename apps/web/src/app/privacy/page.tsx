import type { Metadata } from "next";
import Link from "next/link";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Privacy Policy & Data Handling — QuackType",
  description:
    "How QuackType handles guest preferences, optional account data, leaderboards, cookies, children's privacy, and self-service account deletion.",
  path: "/privacy",
});

function getSupportEmail(): string {
  return (
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() ||
    "support@quacktype.com"
  );
}

export default function PrivacyPage() {
  const supportEmail = getSupportEmail();

  return (
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <article className="space-y-8">
        <header className="space-y-2 border-b border-[var(--border)] pb-6">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text)]">
            Privacy Policy
          </h1>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            QuackType is built to stay lightweight and transparent. You can
            practice as a guest without creating an account, or sign in to save
            your scores and settings.
          </p>
        </header>

        <section className="space-y-2.5">
          <h2 className="text-base font-semibold text-[var(--text)]">
            1. Guest Play
          </h2>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            No account is required to play solo or multiplayer sprints. When you
            play as a guest, your visual preferences (theme, font, text size,
            caret style) and optional guest display name are stored solely in
            your browser&apos;s <code className="text-[var(--text)]">localStorage</code>.
            Zero personal data from guest sessions is stored in our database.
          </p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-semibold text-[var(--text)]">
            2. Account Data Collected
          </h2>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            If you choose to create an account, we store only the information
            needed to run your profile and competitive rankings:
          </p>
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[var(--muted)]">
            <li>
              <strong className="font-medium text-[var(--text)]">
                Account &amp; authentication data:
              </strong>{" "}
              email address, display name, scrypt-hashed password (for email and
              password accounts) or GitHub/Google OAuth account link, and
              essential session cookies.
            </li>
            <li>
              <strong className="font-medium text-[var(--text)]">
                Session &amp; security metadata:
              </strong>{" "}
              active sessions store your IP address and User-Agent for security
              and rate limiting, and are permanently deleted when your account
              is deleted.
            </li>
            <li>
              <strong className="font-medium text-[var(--text)]">
                Synced preferences:
              </strong>{" "}
              your visual settings and layout configuration.
            </li>
            <li>
              <strong className="font-medium text-[var(--text)]">
                Gameplay statistics:
              </strong>{" "}
              lifetime totals (games played, average WPM, words typed,
              multiplayer wins), Personal Bests per difficulty and mode, and a
              rolling history of your last 25 completed matches.
            </li>
            <li>
              <strong className="font-medium text-[var(--text)]">
                Optional supporter &amp; tip billing metadata:
              </strong>{" "}
              if you choose to purchase the Supporter Pack or send a voluntary
              tip, we store your Stripe customer ID and a payment ledger
              (amount, currency, kind, and status) to grant or revoke supporter
              perks. Card details are entered directly on Stripe and never touch
              QuackType servers.
            </li>
          </ul>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-semibold text-[var(--text)]">
            3. Public Leaderboard &amp; Player Profile Visibility
          </h2>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            Your display name and ranked Personal Best scores appear publicly on
            the{" "}
            <Link
              href="/leaderboard"
              className="text-[var(--accent)] underline-offset-4 hover:underline"
            >
              Leaderboard
            </Link>
            . Signed-in accounts also have a public player profile discoverable
            via player search and leaderboard links, showing only your display
            name, duck cosmetics, join month/year, clean lifetime stats,
            personal bests, and recent solo or public matches.
          </p>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            Your email address, OAuth avatar URL, subscription plan, role,
            private room matches, and flagged runs or keystroke telemetry are
            never displayed publicly. You can hide your public profile and
            match history from search and profile pages at any time in your{" "}
            <Link
              href="/profile"
              className="text-[var(--accent)] underline-offset-4 hover:underline"
            >
              Profile
            </Link>{" "}
            or{" "}
            <Link
              href="/settings"
              className="text-[var(--accent)] underline-offset-4 hover:underline"
            >
              Settings
            </Link>
            . Your friends list and friend requests remain private to your
            account and are never listed publicly.
          </p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-semibold text-[var(--text)]">
            4. Infrastructure &amp; Subprocessors
          </h2>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            QuackType relies on the following core infrastructure providers
            to operate the service:
          </p>
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[var(--muted)]">
            <li>
              <strong className="font-medium text-[var(--text)]">Vercel</strong>{" "}
              for web application hosting and delivery.
            </li>
            <li>
              <strong className="font-medium text-[var(--text)]">
                Cloudflare
              </strong>{" "}
              (Workers and Durable Objects) for live multiplayer rooms and
              real-time race coordination.
            </li>
            <li>
              <strong className="font-medium text-[var(--text)]">
                Neon Postgres
              </strong>{" "}
              for managed relational database storage.
            </li>
            <li>
              <strong className="font-medium text-[var(--text)]">
                Better Auth
              </strong>{" "}
              (open-source authentication library running within our
              application, not a third-party SaaS subprocessor) for
              authentication and session management.
            </li>
            <li>
              <strong className="font-medium text-[var(--text)]">
                GitHub &amp; Google OAuth (optional)
              </strong>{" "}
              only if you choose to sign in with those providers.
            </li>
            <li>
              <strong className="font-medium text-[var(--text)]">
                Stripe (optional)
              </strong>{" "}
              for processing optional one-time Supporter Pack purchases and
              voluntary creator tips.
            </li>
          </ul>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-semibold text-[var(--text)]">
            5. Cookies &amp; Local Storage
          </h2>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            We use essential session cookies to keep signed-in users
            authenticated and browser{" "}
            <code className="text-[var(--text)]">localStorage</code> to save
            visual and guest preferences. We do not use third-party advertising
            cookies or cross-site ad trackers.
          </p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-semibold text-[var(--text)]">
            6. Children&apos;s Privacy (COPPA &amp; GDPR-K)
          </h2>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            QuackType accounts are intended for users who are at least 13
            years old (or at least 16 years old where required in the EEA and
            UK). We do not knowingly collect personal data from children under
            13. If you believe a child under the applicable age limit has
            created an account, please contact us at{" "}
            <a
              href={`mailto:${supportEmail}`}
              className="text-[var(--accent)] underline-offset-4 hover:underline"
            >
              {supportEmail}
            </a>{" "}
            so we can promptly delete the account.
          </p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-semibold text-[var(--text)]">
            7. Your Rights &amp; Account Deletion
          </h2>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            You can permanently delete your account at any time from your{" "}
            <Link
              href="/profile"
              className="text-[var(--accent)] underline-offset-4 hover:underline"
            >
              Profile
            </Link>{" "}
            page. Self-service account deletion immediately and permanently
            removes your user account, active sessions, linked OAuth or password
            credentials, synced preferences, friends and friend requests,
            lifetime stats, public leaderboard entries, match history, and local
            payment ledger rows via cascading database deletion (Stripe retains
            external payment records as required by financial and tax laws).
          </p>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            For any privacy questions or data requests, contact{" "}
            <a
              href={`mailto:${supportEmail}`}
              className="text-[var(--accent)] underline-offset-4 hover:underline"
            >
              {supportEmail}
            </a>
            . You can also review our{" "}
            <Link
              href="/terms"
              className="text-[var(--accent)] underline-offset-4 hover:underline"
            >
              Terms of Service
            </Link>
            .
          </p>
        </section>
      </article>
    </main>
  );
}
