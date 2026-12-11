import { describe, expect, it } from "vitest";
import { metadata as aboutMetadata } from "@/app/about/page";
import { metadata as blogMetadata } from "@/app/blog/page";
import { metadata as changelogMetadata } from "@/app/changelog/page";
import { metadata as faqMetadata } from "@/app/faq/page";
import { metadata as friendsMetadata } from "@/app/friends/page";
import { metadata as leaderboardMetadata } from "@/app/leaderboard/page";
import { metadata as multiplayerMetadata } from "@/app/multiplayer/page";
import { metadata as notFoundMetadata } from "@/app/not-found";
import { metadata as homeMetadata } from "@/app/page";
import { metadata as pricingMetadata } from "@/app/pricing/page";
import { metadata as privacyMetadata } from "@/app/privacy/page";
import { metadata as profileMetadata } from "@/app/profile/page";
import { metadata as settingsMetadata } from "@/app/settings/page";
import { metadata as supportMetadata } from "@/app/support/page";
import { metadata as termsMetadata } from "@/app/terms/page";
import { metadata as vsNitroTypeMetadata } from "@/app/vs/nitro-type/page";
import { metadata as vsTypeRacerMetadata } from "@/app/vs/typeracer/page";
import {
  OG_IMAGE_HEIGHT,
  OG_IMAGE_URL,
  OG_IMAGE_WIDTH,
  SITE_ORIGIN,
  buildCanonicalUrl,
  buildPageMetadata,
} from "../seo";

describe("seo metadata helpers", () => {
  it("builds self-referencing canonical URLs and full 1200x630 social cards", () => {
    expect(buildCanonicalUrl("/")).toBe(`${SITE_ORIGIN}/`);
    expect(buildCanonicalUrl("/multiplayer")).toBe(`${SITE_ORIGIN}/multiplayer`);

    const meta = buildPageMetadata({
      title: "Multiplayer Duck Races & Live Lobbies — QuackType",
      description: "Live 4-player duck races.",
      path: "/multiplayer",
    });

    expect(meta.alternates?.canonical).toBe(`${SITE_ORIGIN}/multiplayer`);
    expect(meta.openGraph).toMatchObject({
      title: "Multiplayer Duck Races & Live Lobbies — QuackType",
      description: "Live 4-player duck races.",
      url: `${SITE_ORIGIN}/multiplayer`,
      images: [
        expect.objectContaining({
          url: OG_IMAGE_URL,
          width: OG_IMAGE_WIDTH,
          height: OG_IMAGE_HEIGHT,
        }),
      ],
    });
    expect(meta.twitter).toMatchObject({
      card: "summary_large_image",
      images: [OG_IMAGE_URL],
    });
  });

  it("enforces unique 30-60 character titles, self-referencing canonicals, and social images on every page", () => {
    const pages = [
      { path: "/", metadata: homeMetadata },
      { path: "/multiplayer", metadata: multiplayerMetadata },
      { path: "/leaderboard", metadata: leaderboardMetadata },
      { path: "/settings", metadata: settingsMetadata },
      { path: "/profile", metadata: profileMetadata },
      { path: "/support", metadata: supportMetadata },
      { path: "/friends", metadata: friendsMetadata },
      { path: "/privacy", metadata: privacyMetadata },
      { path: "/terms", metadata: termsMetadata },
      { path: "/pricing", metadata: pricingMetadata },
      { path: "/about", metadata: aboutMetadata },
      { path: "/faq", metadata: faqMetadata },
      { path: "/changelog", metadata: changelogMetadata },
      { path: "/vs/typeracer", metadata: vsTypeRacerMetadata },
      { path: "/vs/nitro-type", metadata: vsNitroTypeMetadata },
      { path: "/blog", metadata: blogMetadata },
    ];

    const seenTitles = new Set<string>();
    for (const entry of pages) {
      const title =
        typeof entry.metadata.title === "string" ? entry.metadata.title : "";
      expect(
        title.length,
        `Expected ${entry.path} title "${title}" to be 30-60 chars`,
      ).toBeGreaterThanOrEqual(30);
      expect(
        title.length,
        `Expected ${entry.path} title "${title}" to be 30-60 chars`,
      ).toBeLessThanOrEqual(60);
      expect(seenTitles.has(title)).toBe(false);
      seenTitles.add(title);

      expect(entry.metadata.alternates?.canonical).toBe(
        buildCanonicalUrl(entry.path),
      );
      expect(entry.metadata.openGraph?.title).toBe(title);
      expect(entry.metadata.openGraph?.description).toBeTruthy();
      expect(entry.metadata.openGraph?.images).toBeTruthy();
    }

    const notFoundTitle =
      typeof notFoundMetadata.title === "string" ? notFoundMetadata.title : "";
    expect(notFoundTitle.length).toBeGreaterThanOrEqual(30);
    expect(notFoundTitle.length).toBeLessThanOrEqual(60);
  });
});
