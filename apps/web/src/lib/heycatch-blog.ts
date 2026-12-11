export const DEFAULT_HEYCATCH_API_BASE = "https://api.heycatch.ai/v1";
export const PRODUCTION_SITE_ORIGIN = "https://quacktype.com";
export const CACHE_TTL_MS = 120_000;

const PAGE_LIMIT = 50;
const DEFAULT_TIMEOUT_MS = 3_000;
const NAV_CHECK_TIMEOUT_MS = 400;

export interface HeyCatchArticleSummary {
  id: string;
  slug: string;
  title: string;
  meta_description: string;
  published: string;
  updated: string;
  read_time: number;
  keywords: string[];
  featured_image: string;
  language: string;
  published_at: string;
  updated_at: string;
  hero_image_url: string;
}

export interface HeyCatchArticleDetail extends HeyCatchArticleSummary {
  content_html: string;
  jsonLd?: Record<string, unknown> | null;
  content_markdown?: string;
}

interface HeyCatchArticlesListResponse {
  articles: HeyCatchArticleSummary[];
  total: number;
  limit: number;
  offset: number;
}

interface HeyCatchArticleDetailResponse {
  article: HeyCatchArticleDetail;
}

export type BlogArticleLookupResult =
  | { status: "ok"; article: HeyCatchArticleDetail }
  | { status: "not_found" }
  | { status: "error" };

export type BlogFetchImpl = (
  input: string,
  init?: RequestInit & { next?: { revalidate?: number } },
) => Promise<Response>;

type FetchJsonResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number };

let hasArticlesCache: { value: boolean; fetchedAtMs: number } | null = null;
let articlesListCache: {
  articles: HeyCatchArticleSummary[];
  fetchedAtMs: number;
} | null = null;
const articleDetailCache = new Map<
  string,
  { article: HeyCatchArticleDetail; fetchedAtMs: number }
>();

export function resetBlogCacheForTests(): void {
  hasArticlesCache = null;
  articlesListCache = null;
  articleDetailCache.clear();
}

function getApiBase(): string {
  const configured = process.env.HEYCATCH_API_BASE?.trim();
  const base = configured || DEFAULT_HEYCATCH_API_BASE;
  return base.replace(/\/+$/, "");
}

function getApiKey(): string | null {
  return process.env.HEYCATCH_API_KEY?.trim() || null;
}

function shouldSkipNetwork(fetchImpl?: BlogFetchImpl): boolean {
  return !fetchImpl && process.env.NODE_ENV === "test";
}

function parseRetryAfterSeconds(rawHeader: string | null): number {
  const parsed = Number(rawHeader?.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 1;
  }
  return Math.min(5, Math.max(1, Math.ceil(parsed)));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function performSingleGet(
  url: string,
  timeoutMs: number,
  fetchImpl?: BlogFetchImpl,
): Promise<Response> {
  const runner = fetchImpl ?? (globalThis.fetch as BlogFetchImpl);
  return runner(url, {
    method: "GET",
    next: { revalidate: 120 },
    signal: AbortSignal.timeout(timeoutMs),
  });
}

async function fetchHeyCatchJson<T>(
  url: string,
  options: { timeoutMs?: number; fetchImpl?: BlogFetchImpl } = {},
): Promise<FetchJsonResult<T>> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  try {
    let response = await performSingleGet(url, timeoutMs, options.fetchImpl);

    if (response.status === 429) {
      const waitSec = parseRetryAfterSeconds(
        response.headers?.get("Retry-After") ?? null,
      );
      await sleep(waitSec * 1_000);
      response = await performSingleGet(url, timeoutMs, options.fetchImpl);
    }

    if (!response.ok) {
      return { ok: false, status: response.status };
    }

    const data = (await response.json()) as T;
    return { ok: true, data };
  } catch {
    return { ok: false, status: 0 };
  }
}

/**
 * Checks whether any published articles exist (`limit=1`) for showing the
 * "Blog" navigation link, using a short timeout and 2-minute cache.
 */
export async function hasPublishedBlogArticles(
  fetchImpl?: BlogFetchImpl,
): Promise<boolean> {
  if (shouldSkipNetwork(fetchImpl)) {
    return false;
  }

  const apiKey = getApiKey();
  if (!apiKey) {
    return false;
  }

  const now = Date.now();
  if (hasArticlesCache && now - hasArticlesCache.fetchedAtMs < CACHE_TTL_MS) {
    return hasArticlesCache.value;
  }

  const url = `${getApiBase()}/articles?key=${encodeURIComponent(apiKey)}&limit=1&offset=0`;
  const result = await fetchHeyCatchJson<HeyCatchArticlesListResponse>(url, {
    timeoutMs: NAV_CHECK_TIMEOUT_MS,
    fetchImpl,
  });

  if (result.ok && typeof result.data.total === "number") {
    const hasAny = result.data.total > 0;
    hasArticlesCache = { value: hasAny, fetchedAtMs: now };
    return hasAny;
  }

  return hasArticlesCache?.value ?? false;
}

/**
 * Fetches every published article from HeyCatch (`offset += 50` until `total`),
 * returning the last-good cached list or `[]` if an error occurs.
 */
export async function listAllBlogArticles(
  fetchImpl?: BlogFetchImpl,
): Promise<HeyCatchArticleSummary[]> {
  if (shouldSkipNetwork(fetchImpl)) {
    return [];
  }

  const rawApiKey = getApiKey();
  if (!rawApiKey) {
    return [];
  }

  const now = Date.now();
  if (articlesListCache && now - articlesListCache.fetchedAtMs < CACHE_TTL_MS) {
    return articlesListCache.articles;
  }

  const apiBase = getApiBase();
  const apiKey = encodeURIComponent(rawApiKey);
  const collected: HeyCatchArticleSummary[] = [];
  let offset = 0;
  let total = Number.POSITIVE_INFINITY;

  while (collected.length < total) {
    const url = `${apiBase}/articles?key=${apiKey}&limit=${PAGE_LIMIT}&offset=${offset}`;
    const result = await fetchHeyCatchJson<HeyCatchArticlesListResponse>(url, {
      timeoutMs: DEFAULT_TIMEOUT_MS,
      fetchImpl,
    });

    if (!result.ok) {
      if (result.status === 403) {
        return [];
      }
      return articlesListCache?.articles ?? [];
    }

    if (!Array.isArray(result.data.articles)) {
      return articlesListCache?.articles ?? [];
    }

    const pageItems = result.data.articles;
    total =
      typeof result.data.total === "number"
        ? result.data.total
        : pageItems.length;

    if (pageItems.length === 0) {
      break;
    }

    collected.push(...pageItems);
    offset += PAGE_LIMIT;
  }

  articlesListCache = { articles: collected, fetchedAtMs: now };
  hasArticlesCache = { value: collected.length > 0, fetchedAtMs: now };
  return collected;
}

/**
 * Fetches a single published article by slug (or id) with 2-minute caching
 * and clean 404/error distinction.
 */
export async function getBlogArticleBySlug(
  slug: string,
  fetchImpl?: BlogFetchImpl,
): Promise<BlogArticleLookupResult> {
  if (shouldSkipNetwork(fetchImpl)) {
    return { status: "not_found" };
  }

  const apiKey = getApiKey();
  if (!apiKey) {
    return { status: "not_found" };
  }

  const trimmedSlug = slug.trim();
  if (!trimmedSlug) {
    return { status: "not_found" };
  }

  const now = Date.now();
  const cached = articleDetailCache.get(trimmedSlug);
  if (cached && now - cached.fetchedAtMs < CACHE_TTL_MS) {
    return { status: "ok", article: cached.article };
  }

  const url = `${getApiBase()}/articles/${encodeURIComponent(trimmedSlug)}?key=${encodeURIComponent(apiKey)}`;
  const result = await fetchHeyCatchJson<HeyCatchArticleDetailResponse>(url, {
    timeoutMs: DEFAULT_TIMEOUT_MS,
    fetchImpl,
  });

  if (result.ok) {
    if (result.data?.article) {
      articleDetailCache.set(trimmedSlug, {
        article: result.data.article,
        fetchedAtMs: now,
      });
      return { status: "ok", article: result.data.article };
    }
    return { status: "error" };
  }

  if (result.status === 404) {
    return { status: "not_found" };
  }

  if (result.status !== 403 && cached) {
    return { status: "ok", article: cached.article };
  }

  return { status: "error" };
}

/**
 * Formats an ISO date or timestamp string for blog index/post display.
 */
export function formatBlogDate(rawDate: string): string {
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) {
    return rawDate;
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}
