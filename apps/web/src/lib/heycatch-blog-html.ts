import sanitizeHtml from "sanitize-html";

export interface BlogTocItem {
  id: string;
  text: string;
}

export interface PreparedBlogContent {
  takeawaysHtml: string | null;
  toc: BlogTocItem[];
  bodyHtml: string;
}

const RTL_LANGUAGES = new Set(["ar", "he", "fa", "ur"]);

const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "p",
    "ul",
    "ol",
    "li",
    "table",
    "thead",
    "tbody",
    "tfoot",
    "tr",
    "th",
    "td",
    "caption",
    "colgroup",
    "col",
    "a",
    "blockquote",
    "strong",
    "b",
    "em",
    "i",
    "code",
    "pre",
    "br",
    "hr",
    "span",
    "div",
    "sup",
    "sub",
    "figure",
    "figcaption",
    "img",
  ],
  allowedAttributes: {
    h2: ["id"],
    h3: ["id"],
    h4: ["id"],
    a: ["href", "title", "target", "rel"],
    img: ["src", "alt", "width", "height"],
    th: ["colspan", "rowspan", "scope"],
    td: ["colspan", "rowspan"],
    col: ["span"],
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesByTag: {
    img: ["http", "https"],
  },
  disallowedTagsMode: "discard",
};

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/g, " ");
}

function stripTagsAndCollapseWhitespace(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ""))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Sanitizes HeyCatch `content_html`, preserving safe prose elements and `id`
 * attributes on headings for table-of-contents anchor navigation.
 */
export function sanitizeBlogHtml(rawHtml: string): string {
  return sanitizeHtml(rawHtml, SANITIZE_OPTIONS);
}

/**
 * Sanitizes `content_html`, extracts the ordered TOC from `<h2 id="...">`
 * (excluding `id="faq"` and headings without `id`), and splits out the
 * leading Key takeaways section so the TOC renders immediately after it.
 */
export function prepareBlogArticleContent(rawHtml: string): PreparedBlogContent {
  const sanitized = sanitizeBlogHtml(rawHtml);

  const toc: BlogTocItem[] = [];
  const h2Regex = /<h2\b([^>]*)>([\s\S]*?)<\/h2>/gi;
  let match: RegExpExecArray | null;

  while ((match = h2Regex.exec(sanitized)) !== null) {
    const attrs = match[1] ?? "";
    const inner = match[2] ?? "";
    const idMatch = attrs.match(/\bid=(?:"([^"]+)"|'([^']+)')/i);
    const id = (idMatch?.[1] ?? idMatch?.[2] ?? "").trim();
    if (!id || id.toLowerCase() === "faq") {
      continue;
    }

    const text = stripTagsAndCollapseWhitespace(inner);
    if (text) {
      toc.push({ id, text });
    }
  }

  const leadingTakeawaysRegex =
    /^\s*(<h2(?:\s[^>]*)?>\s*Key\s+takeaways\s*<\/h2>\s*(?:<ul\b[\s\S]*?<\/ul>|<ol\b[\s\S]*?<\/ol>))/i;
  const takeawaysMatch = sanitized.match(leadingTakeawaysRegex);

  if (takeawaysMatch && takeawaysMatch[1]) {
    const takeawaysHtml = takeawaysMatch[1];
    const bodyHtml = sanitized.slice(takeawaysMatch[0].length).trimStart();
    return { takeawaysHtml, toc, bodyHtml };
  }

  return {
    takeawaysHtml: null,
    toc,
    bodyHtml: sanitized,
  };
}

/**
 * Serializes article JSON-LD safely for inline `<script type="application/ld+json">`,
 * filling `url` and `mainEntityOfPage` with the canonical URL when missing and
 * escaping `<` characters as `\u003c`.
 */
export function buildSafeArticleJsonLd(
  jsonLd: Record<string, unknown> | null | undefined,
  canonicalUrl: string,
): string | null {
  if (!jsonLd || typeof jsonLd !== "object" || Array.isArray(jsonLd)) {
    return null;
  }

  if (Object.keys(jsonLd).length === 0) {
    return null;
  }

  const cloned: Record<string, unknown> = { ...jsonLd };
  if (typeof cloned.url !== "string" || !cloned.url.trim()) {
    cloned.url = canonicalUrl;
    if (!cloned.mainEntityOfPage) {
      cloned.mainEntityOfPage = canonicalUrl;
    }
  }

  return JSON.stringify(cloned).replace(/</g, "\\u003c");
}

/**
 * Returns `lang` and `dir` attributes when an article's language differs from
 * the site's default `"en"` or uses a right-to-left script.
 */
export function getArticleLanguageAttributes(language?: string | null): {
  lang?: string;
  dir?: "rtl";
} {
  const trimmed = language?.trim();
  if (!trimmed) {
    return {};
  }

  const normalized = trimmed.toLowerCase();
  const baseCode = normalized.split(/[-_]/)[0] ?? normalized;
  const attrs: { lang?: string; dir?: "rtl" } = {};

  if (baseCode !== "en") {
    attrs.lang = trimmed;
  }

  if (RTL_LANGUAGES.has(baseCode)) {
    attrs.dir = "rtl";
  }

  return attrs;
}
