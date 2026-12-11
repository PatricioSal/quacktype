import type { MetadataRoute } from "next";
import {
  PRODUCTION_SITE_ORIGIN,
  listAllBlogArticles,
} from "@/lib/heycatch-blog";

export const revalidate = 120;

const UPDATED_TODAY = new Date("2026-12-11T00:00:00.000Z");
const UPDATED_DEC_09 = new Date("2026-12-09T00:00:00.000Z");

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const articles = await listAllBlogArticles();

  const staticEntries: MetadataRoute.Sitemap = [
    {
      url: `${PRODUCTION_SITE_ORIGIN}/`,
      lastModified: UPDATED_TODAY,
      changeFrequency: "daily",
      priority: 1.0,
    },
    {
      url: `${PRODUCTION_SITE_ORIGIN}/multiplayer`,
      lastModified: UPDATED_TODAY,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${PRODUCTION_SITE_ORIGIN}/leaderboard`,
      lastModified: UPDATED_TODAY,
      changeFrequency: "daily",
      priority: 0.8,
    },
    {
      url: `${PRODUCTION_SITE_ORIGIN}/blog`,
      lastModified: UPDATED_TODAY,
      changeFrequency: "daily",
      priority: 0.8,
    },
    {
      url: `${PRODUCTION_SITE_ORIGIN}/pricing`,
      lastModified: UPDATED_TODAY,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${PRODUCTION_SITE_ORIGIN}/vs/typeracer`,
      lastModified: UPDATED_TODAY,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${PRODUCTION_SITE_ORIGIN}/vs/nitro-type`,
      lastModified: UPDATED_TODAY,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${PRODUCTION_SITE_ORIGIN}/faq`,
      lastModified: UPDATED_TODAY,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${PRODUCTION_SITE_ORIGIN}/about`,
      lastModified: UPDATED_TODAY,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${PRODUCTION_SITE_ORIGIN}/changelog`,
      lastModified: UPDATED_TODAY,
      changeFrequency: "weekly",
      priority: 0.7,
    },
    {
      url: `${PRODUCTION_SITE_ORIGIN}/support`,
      lastModified: UPDATED_DEC_09,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: `${PRODUCTION_SITE_ORIGIN}/privacy`,
      lastModified: UPDATED_DEC_09,
      changeFrequency: "yearly",
      priority: 0.4,
    },
    {
      url: `${PRODUCTION_SITE_ORIGIN}/terms`,
      lastModified: UPDATED_DEC_09,
      changeFrequency: "yearly",
      priority: 0.4,
    },
  ];

  const blogEntries: MetadataRoute.Sitemap = articles.map((article) => {
    const updatedRaw = article.updated || article.updated_at || article.published;
    const parsedDate = updatedRaw ? new Date(updatedRaw) : UPDATED_TODAY;
    return {
      url: `${PRODUCTION_SITE_ORIGIN}/blog/${encodeURIComponent(article.slug)}`,
      lastModified: Number.isNaN(parsedDate.getTime())
        ? UPDATED_TODAY
        : parsedDate,
      changeFrequency: "weekly",
      priority: 0.7,
    };
  });

  return [...staticEntries, ...blogEntries];
}
