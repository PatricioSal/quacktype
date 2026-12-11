import { describe, expect, it } from "vitest";
import {
  buildSafeArticleJsonLd,
  getArticleLanguageAttributes,
  prepareBlogArticleContent,
  sanitizeBlogHtml,
} from "../heycatch-blog-html";

describe("sanitizeBlogHtml", () => {
  it("strips dangerous tags, event handlers, and javascript: URLs while preserving prose tags and h2 id attributes", () => {
    const dirty = `
      <h1>Duplicate title</h1>
      <script>alert("xss")</script>
      <style>body { color: red; }</style>
      <iframe src="https://evil.example"></iframe>
      <h2 id="wpm-drills" onclick="evil()">WPM Drills</h2>
      <p>Practice <strong onclick="hack()">daily</strong> and <a href="javascript:alert(1)">bad link</a> or <a href="https://quacktype.com">good link</a>.</p>
      <table><thead><tr><th colspan="2">Stats</th></tr></thead><tbody><tr><td>120</td><td>98%</td></tr></tbody></table>
    `;

    const clean = sanitizeBlogHtml(dirty);

    expect(clean).not.toContain("<h1");
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("<style");
    expect(clean).not.toContain("<iframe");
    expect(clean).not.toContain("onclick");
    expect(clean).not.toContain("javascript:");
    expect(clean).toContain('<h2 id="wpm-drills">WPM Drills</h2>');
    expect(clean).toContain('<a href="https://quacktype.com">good link</a>');
    expect(clean).toContain("<table>");
  });
});

describe("prepareBlogArticleContent", () => {
  it("splits leading Key takeaways and builds TOC from h2 ids in order while excluding faq and id-less headings", () => {
    const rawHtml = `
      <h2>Key takeaways</h2>
      <ul><li>Focus on accuracy first.</li><li>Use 30-word sprints.</li></ul>
      <h2 id="why-accuracy-matters">Why <strong>accuracy</strong> matters</h2>
      <p>Slow down to speed up.</p>
      <h2>Unindexed Subheading</h2>
      <h2 id="race-strategy">Race strategy &amp; pacing</h2>
      <p>Stay calm on Strict Word Lock.</p>
      <h2 id="faq">FAQ</h2>
      <h3>How fast should I aim?</h3>
    `;

    const prepared = prepareBlogArticleContent(rawHtml);

    expect(prepared.takeawaysHtml).toContain("Key takeaways");
    expect(prepared.takeawaysHtml).toContain("Focus on accuracy first.");
    expect(prepared.bodyHtml).not.toContain("Key takeaways");
    expect(prepared.bodyHtml).toContain('<h2 id="why-accuracy-matters">');
    expect(prepared.bodyHtml).toContain('<h2 id="faq">FAQ</h2>');

    expect(prepared.toc).toEqual([
      { id: "why-accuracy-matters", text: "Why accuracy matters" },
      { id: "race-strategy", text: "Race strategy & pacing" },
    ]);
  });

  it("handles articles without Key takeaways and returns empty TOC when no h2 qualifies", () => {
    const rawHtml = `
      <p>Intro paragraph.</p>
      <h2>Plain Heading</h2>
      <h2 id="faq">FAQ</h2>
    `;

    const prepared = prepareBlogArticleContent(rawHtml);

    expect(prepared.takeawaysHtml).toBeNull();
    expect(prepared.toc).toEqual([]);
    expect(prepared.bodyHtml).toContain("<p>Intro paragraph.</p>");
  });
});

describe("buildSafeArticleJsonLd", () => {
  it("fills url and mainEntityOfPage when missing and escapes < as \\u003c", () => {
    const canonical = "https://quacktype.com/blog/wpm-guide";
    const serialized = buildSafeArticleJsonLd(
      {
        "@context": "https://schema.org",
        "@type": "Article",
        headline: "Speed <script> Guide",
      },
      canonical,
    );

    expect(serialized).not.toBeNull();
    expect(serialized).not.toContain("<");
    expect(serialized).toContain("\\u003cscript>");
    const parsed = JSON.parse(serialized!.replace(/\\u003c/g, "<"));
    expect(parsed.url).toBe(canonical);
    expect(parsed.mainEntityOfPage).toBe(canonical);
  });

  it("returns null for empty objects", () => {
    expect(buildSafeArticleJsonLd({}, "https://quacktype.com/blog/x")).toBeNull();
    expect(buildSafeArticleJsonLd(null, "https://quacktype.com/blog/x")).toBeNull();
  });
});

describe("getArticleLanguageAttributes", () => {
  it("omits lang and dir for English, sets lang for non-English, and sets dir=rtl for RTL scripts", () => {
    expect(getArticleLanguageAttributes("en")).toEqual({});
    expect(getArticleLanguageAttributes("en-US")).toEqual({});
    expect(getArticleLanguageAttributes("de")).toEqual({ lang: "de" });
    expect(getArticleLanguageAttributes("ar")).toEqual({
      lang: "ar",
      dir: "rtl",
    });
    expect(getArticleLanguageAttributes("he-IL")).toEqual({
      lang: "he-IL",
      dir: "rtl",
    });
  });
});
