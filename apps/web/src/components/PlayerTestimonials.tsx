import { getBugReportUrl } from "@/components/AppFooter";

export interface PlayerTestimonial {
  handle: string;
  wpmSummary: string;
  quote: string;
  source?: string;
}

/**
 * Real player testimonials collected from active typists.
 * Add 3-5 verified quotes here (handle, WPM outcome, short quote).
 */
export const PLAYER_TESTIMONIALS: readonly PlayerTestimonial[] = [];

export function PlayerTestimonials() {
  const feedbackUrl = getBugReportUrl(process.env.NEXT_PUBLIC_GITHUB_REPO_URL);

  return (
    <section
      aria-labelledby="community-testimonials-heading"
      className="mt-10 w-full max-w-4xl space-y-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="community-testimonials-heading"
          className="text-lg font-semibold tracking-tight text-[var(--text)]"
        >
          From the typing community
        </h2>
        <span className="text-xs text-[var(--muted)]">
          Verified players &amp; real sprint outcomes
        </span>
      </div>

      {PLAYER_TESTIMONIALS.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PLAYER_TESTIMONIALS.map((item) => (
            <blockquote
              key={item.handle}
              className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs"
            >
              <p className="leading-relaxed text-[var(--text)]">
                &ldquo;{item.quote}&rdquo;
              </p>
              <footer className="flex items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5 text-[var(--muted)]">
                <span className="font-semibold text-[var(--text)]">
                  {item.handle}
                </span>
                <span className="font-mono text-[var(--accent)]">
                  {item.wpmSummary}
                </span>
              </footer>
            </blockquote>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)]/75 p-5 text-xs leading-relaxed text-[var(--muted)]">
          <p className="text-sm font-medium text-[var(--text)]">
            Early player notes open
          </p>
          <p className="mt-1.5">
            We are collecting real WPM improvement notes and race feedback from
            early typists — no stock quotes or paid reviews. Hit a new Personal
            Best or finished a 4-player lobby rematch?{" "}
            <a
              href={feedbackUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-[var(--accent)] underline-offset-2 hover:underline"
            >
              Share your handle and WPM note on GitHub
            </a>
            .
          </p>
        </div>
      )}
    </section>
  );
}
