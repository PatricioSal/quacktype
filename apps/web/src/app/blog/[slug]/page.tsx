import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  PageBreadcrumbs,
  RelatedPages,
  type RelatedPageLink,
} from "@/components/RelatedPages";
import { getRequestCspNonce } from "@/lib/csp-nonce";
import {
  PRODUCTION_SITE_ORIGIN,
  formatBlogDate,
  getBlogArticleBySlug,
  listAllBlogArticles,
  type HeyCatchArticleDetail,
  type HeyCatchArticleSummary,
} from "@/lib/heycatch-blog";
import {
  buildSafeArticleJsonLd,
  getArticleLanguageAttributes,
  prepareBlogArticleContent,
} from "@/lib/heycatch-blog-html";
import {
  OG_IMAGE_HEIGHT,
  OG_IMAGE_URL,
  OG_IMAGE_WIDTH,
} from "@/lib/seo";

export const revalidate = 120;

interface BlogPostPageProps {
  params: Promise<{ slug: string }>;
}

const CORE_RELATED_LINKS: readonly RelatedPageLink[] = [
  {
    href: "/",
    title: "Play Solo WPM Sprints",
    description:
      "Measure your WPM and accuracy on fresh 30-word randomized prompts.",
  },
  {
    href: "/multiplayer",
    title: "Race 4-Player Duck Lobbies",
    description:
      "Compete live against human opponents or the labeled Pacer Bot.",
  },
  {
    href: "/leaderboard",
    title: "Global Leaderboard",
    description:
      "Compare server-verified Personal Bests across Easy, Medium, and Hard.",
  },
  {
    href: "/pricing",
    title: "Free Forever & $5 Pack",
    description:
      "See everything included for $0 in browser with no account required.",
  },
];

function getSafeImageUrl(
  heroUrl?: string | null,
  featuredUrl?: string | null,
): string | null {
  for (const candidate of [heroUrl, featuredUrl]) {
    const trimmed = candidate?.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.toString();
      }
    } catch {
      // Ignore invalid image URLs.
    }
  }
  return null;
}

function selectRelatedLinks(
  current: HeyCatchArticleDetail,
  allArticles: readonly HeyCatchArticleSummary[],
): RelatedPageLink[] {
  const currentKeywords = new Set(
    (current.keywords ?? []).map((kw) => kw.toLowerCase()),
  );

  const scored = allArticles
    .filter((candidate) => candidate.slug !== current.slug)
    .map((candidate) => {
      const overlap = (candidate.keywords ?? []).filter((kw) =>
        currentKeywords.has(kw.toLowerCase()),
      ).length;
      return { candidate, overlap };
    })
    .sort((a, b) => b.overlap - a.overlap);

  const selected: RelatedPageLink[] = scored.slice(0, 3).map(({ candidate }) => ({
    href: `/blog/${encodeURIComponent(candidate.slug)}`,
    title: candidate.title,
    description: `${candidate.read_time > 0 ? `${candidate.read_time} min read · ` : ""}Read on the QuackType Blog.`,
  }));

  for (const fallback of CORE_RELATED_LINKS) {
    if (selected.length >= 4) break;
    selected.push(fallback);
  }

  return selected;
}

function buildFallbackArticleJsonLd(
  article: HeyCatchArticleDetail,
  canonicalUrl: string,
): string {
  const payload = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: article.title,
    description: article.meta_description,
    url: canonicalUrl,
    mainEntityOfPage: canonicalUrl,
    datePublished: article.published_at || article.published,
    dateModified:
      article.updated_at ||
      article.updated ||
      article.published_at ||
      article.published,
    author: {
      "@type": "Person",
      name: "Patricio",
      url: "https://github.com/PatricioSal",
    },
    publisher: {
      "@type": "Organization",
      name: "QuackType",
      url: PRODUCTION_SITE_ORIGIN,
    },
  };
  return JSON.stringify(payload).replace(/</g, "\\u003c");
}

export async function generateMetadata({
  params,
}: BlogPostPageProps): Promise<Metadata> {
  const { slug } = await params;
  const result = await getBlogArticleBySlug(slug);

  if (result.status !== "ok") {
    return {
      title: "Page Not Found (404) — QuackType",
      description: "The article you requested could not be found on QuackType.",
    };
  }

  const { article } = result;
  const canonicalUrl = `${PRODUCTION_SITE_ORIGIN}/blog/${encodeURIComponent(article.slug)}`;
  const socialImage =
    getSafeImageUrl(article.hero_image_url, article.featured_image) ??
    OG_IMAGE_URL;

  return {
    title: article.title,
    description: article.meta_description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: article.title,
      description: article.meta_description,
      type: "article",
      url: canonicalUrl,
      images: [
        {
          url: socialImage,
          width: OG_IMAGE_WIDTH,
          height: OG_IMAGE_HEIGHT,
          alt: article.title,
        },
      ],
      ...(article.published_at || article.published
        ? { publishedTime: article.published_at || article.published }
        : {}),
      ...(article.updated_at || article.updated
        ? { modifiedTime: article.updated_at || article.updated }
        : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: article.title,
      description: article.meta_description,
      images: [socialImage],
    },
  };
}

export default async function BlogPostPage({ params }: BlogPostPageProps) {
  const { slug } = await params;
  const [result, allArticles, nonce] = await Promise.all([
    getBlogArticleBySlug(slug),
    listAllBlogArticles(),
    getRequestCspNonce(),
  ]);

  if (result.status !== "ok") {
    notFound();
  }

  const { article } = result;
  const canonicalUrl = `${PRODUCTION_SITE_ORIGIN}/blog/${encodeURIComponent(article.slug)}`;
  const { takeawaysHtml, toc, bodyHtml } = prepareBlogArticleContent(
    article.content_html,
  );
  const safeJsonLd =
    buildSafeArticleJsonLd(article.jsonLd, canonicalUrl) ??
    buildFallbackArticleJsonLd(article, canonicalUrl);
  const { lang, dir } = getArticleLanguageAttributes(article.language);
  const publishedIso = article.published || article.published_at;
  const imageUrl = getSafeImageUrl(
    article.hero_image_url,
    article.featured_image,
  );
  const relatedLinks = selectRelatedLinks(article, allArticles);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6">
      <script
        type="application/ld+json"
        nonce={nonce}
        dangerouslySetInnerHTML={{ __html: safeJsonLd }}
      />

      <PageBreadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "Blog", href: "/blog" },
          { label: article.title },
        ]}
      />

      <div>
        <Link
          href="/blog"
          className="text-xs font-medium text-[var(--muted)] transition-colors hover:text-[var(--accent)]"
        >
          ← Back to Blog
        </Link>
      </div>

      <article lang={lang} dir={dir} className="space-y-6">
        <header className="space-y-3 border-b border-[var(--border)] pb-6">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl">
            {article.title}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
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
        </header>

        {imageUrl ? (
          <img
            src={imageUrl}
            alt={article.title}
            className="h-auto w-full rounded-xl border border-[var(--border)] object-cover"
          />
        ) : null}

        {takeawaysHtml ? (
          <div
            className="blog-prose"
            dangerouslySetInnerHTML={{ __html: takeawaysHtml }}
          />
        ) : null}

        {toc.length > 0 ? (
          <nav
            aria-label="Table of contents"
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5"
          >
            <h2 className="text-sm font-semibold text-[var(--text)]">
              Table of contents
            </h2>
            <ol className="mt-2.5 list-decimal space-y-1.5 pl-5 text-xs sm:text-sm">
              {toc.map((item) => (
                <li key={item.id} className="text-[var(--muted)]">
                  <a
                    href={`#${item.id}`}
                    className="text-[var(--accent)] underline-offset-2 hover:underline"
                  >
                    {item.text}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        ) : null}

        <div
          className="blog-prose"
          dangerouslySetInnerHTML={{ __html: bodyHtml }}
        />
      </article>

      <RelatedPages heading="Related guides & pages" links={relatedLinks} />
    </main>
  );
}
