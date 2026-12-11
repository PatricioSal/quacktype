import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getBlogArticleBySlug,
  hasPublishedBlogArticles,
  listAllBlogArticles,
  resetBlogCacheForTests,
  type BlogFetchImpl,
} from "../heycatch-blog";

function makeSummary(index: number) {
  return {
    id: `id-${index}`,
    slug: `post-${index}`,
    title: `Post ${index}`,
    meta_description: `Description ${index}`,
    published: "2026-12-10",
    updated: "2026-12-11",
    read_time: 5,
    keywords: ["typing"],
    featured_image: "",
    language: "en",
    published_at: "2026-12-10T00:00:00Z",
    updated_at: "2026-12-11T00:00:00Z",
    hero_image_url: "",
  };
}

describe("heycatch-blog API client", () => {
  beforeEach(() => {
    vi.stubEnv("HEYCATCH_API_KEY", "hck_lv_test_key");
  });

  afterEach(() => {
    resetBlogCacheForTests();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("checks hasPublishedBlogArticles with limit=1 and query-param key only (no auth/custom headers)", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchMock: BlogFetchImpl = async (url, init) => {
      calls.push({ url, init });
      return new Response(
        JSON.stringify({ articles: [makeSummary(1)], total: 3, limit: 1, offset: 0 }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const hasArticles = await hasPublishedBlogArticles(fetchMock);
    expect(hasArticles).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain("?key=hck_lv_test_key&limit=1&offset=0");
    expect(calls[0]!.init?.headers).toBeUndefined();

    // Cached within 120s TTL
    const cachedResult = await hasPublishedBlogArticles(fetchMock);
    expect(cachedResult).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("paginates listAllBlogArticles across pages (offset += 50) until total is collected", async () => {
    const requestedUrls: string[] = [];
    const fetchMock: BlogFetchImpl = async (url) => {
      requestedUrls.push(url);
      const parsed = new URL(url);
      const offset = Number(parsed.searchParams.get("offset") ?? "0");
      if (offset === 0) {
        return new Response(
          JSON.stringify({
            articles: Array.from({ length: 50 }, (_, i) => makeSummary(i + 1)),
            total: 52,
            limit: 50,
            offset: 0,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          articles: [makeSummary(51), makeSummary(52)],
          total: 52,
          limit: 50,
          offset: 50,
        }),
        { status: 200 },
      );
    };

    const articles = await listAllBlogArticles(fetchMock);
    expect(articles).toHaveLength(52);
    expect(requestedUrls).toHaveLength(2);
    expect(requestedUrls[0]).toContain("limit=50&offset=0");
    expect(requestedUrls[1]).toContain("limit=50&offset=50");
  });

  it("URL-encodes slug, handles 404 as not_found, and retries once on 429 Retry-After", async () => {
    let attempts = 0;
    const fetchMock: BlogFetchImpl = async (url) => {
      attempts += 1;
      if (url.includes("missing-slug")) {
        return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
      }
      if (attempts === 1) {
        return new Response(JSON.stringify({ error: "Rate limited" }), {
          status: 429,
          headers: { "Retry-After": "1" },
        });
      }
      return new Response(
        JSON.stringify({
          article: {
            ...makeSummary(1),
            slug: "hello world",
            content_html: "<p>Hello</p>",
            jsonLd: {},
          },
        }),
        { status: 200 },
      );
    };

    const okResult = await getBlogArticleBySlug("hello world", fetchMock);
    expect(okResult.status).toBe("ok");
    expect(attempts).toBe(2);

    const missingResult = await getBlogArticleBySlug("missing-slug", fetchMock);
    expect(missingResult).toEqual({ status: "not_found" });
  });

  it("degrades gracefully on network failure or 403 without throwing", async () => {
    const failingFetch: BlogFetchImpl = async () => {
      throw new Error("Network down");
    };

    await expect(listAllBlogArticles(failingFetch)).resolves.toEqual([]);
    await expect(hasPublishedBlogArticles(failingFetch)).resolves.toBe(false);

    const forbiddenFetch: BlogFetchImpl = async () =>
      new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 });
    await expect(listAllBlogArticles(forbiddenFetch)).resolves.toEqual([]);
  });

  it("returns empty results without calling fetch when HEYCATCH_API_KEY is unset", async () => {
    vi.stubEnv("HEYCATCH_API_KEY", "");
    const fetchSpy = vi.fn<BlogFetchImpl>();

    await expect(hasPublishedBlogArticles(fetchSpy)).resolves.toBe(false);
    await expect(listAllBlogArticles(fetchSpy)).resolves.toEqual([]);
    await expect(getBlogArticleBySlug("any-post", fetchSpy)).resolves.toEqual({
      status: "not_found",
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
