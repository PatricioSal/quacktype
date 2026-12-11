import type { Metadata } from "next";
import Link from "next/link";
import {
  formatBlogDate,
  listAllBlogArticles,
} from "@/lib/heycatch-blog";
import { PageBreadcrumbs, RelatedPages } from "@/components/RelatedPages";
import { buildPageMetadata } from "@/lib/seo";

export const revalidate = 120;

export const metadata: Metadata = buildPageMetadata({
  title: "Typing Speed Guides & WPM Blog — QuackType",
  description:
    "Typing speed guides, WPM practice tips, and competitive typing articles from QuackType.",
  path: "/blog",
});

export default async function BlogIndexPage() {
  const articles = await listAllBlogArticles();

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 py-10 sm:px-6">
      <PageBreadcrumbs
        items={[{ label: "Home", href: "/" }, { label: "Blog" }]}
      />

      <header className="space-y-2 border-b border-[var(--border)] pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">
          QuackType Blog
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl">
          Blog
        </h1>
      </header>

      {articles.length === 0 ? (
        <section
          aria-label="Empty blog"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-sm text-[var(--muted)]"
        >
          <p className="font-medium text-[var(--text)]">No articles yet.</p>
          <p className="mt-2 text-xs">
            While new articles are on the way, jump into a free{" "}
            <Link
              href="/"
              className="text-[var(--accent)] underline-offset-2 hover:underline"
            >
              solo sprint
            </Link>{" "}
            or{" "}
            <Link
              href="/multiplayer"
              className="text-[var(--accent)] underline-offset-2 hover:underline"
            >
              4-player duck race
            </Link>
            .
          </p>
        </section>
      ) : (
        <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          {articles.map((article) => {
            const publishedIso = article.published || article.published_at;
            return (
              <li key={article.id || article.slug} className="p-5">
                <article className="flex flex-col gap-1.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                  <h2 className="text-base font-semibold tracking-tight text-[var(--text)]">
                    <Link
                      href={`/blog/${encodeURIComponent(article.slug)}`}
                      className="transition-colors hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      {article.title}
                    </Link>
                  </h2>
                  <div className="flex shrink-0 items-center gap-2 text-xs text-[var(--muted)]">
                    {publishedIso ? (
                      <time dateTime={publishedIso}>
                        {formatBlogDate(publishedIso)}
                      </time>
                    ) : null}
                    {publishedIso && article.read_time > 0 ? (
                      <span aria-hidden="true">·</span>
                    ) : null}
                    {article.read_time > 0 ? (
                      <span>{article.read_time} min read</span>
                    ) : null}
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}

      <RelatedPages
        links={[
          {
            href: "/",
            title: "Play Solo Sprints",
            description:
              "Measure your WPM and accuracy on fresh 30-word prompts.",
          },
          {
            href: "/multiplayer",
            title: "Live 4-Player Duck Races",
            description:
              "Jump into Quick Play or invite friends with a 6-character code.",
          },
          {
            href: "/leaderboard",
            title: "Global Leaderboard",
            description:
              "See top ranked Personal Bests across Easy, Medium, and Hard.",
          },
          {
            href: "/faq",
            title: "Read Typing & Race FAQ",
            description:
              "Answers on human opponents, Pacer Bot, and free guest play.",
          },
        ]}
      />
    </main>
  );
}
