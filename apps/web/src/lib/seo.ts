import type { Metadata } from "next";

export const SITE_ORIGIN = "https://quacktype.com";
export const OG_IMAGE_URL = `${SITE_ORIGIN}/images/og-quacktype.png`;
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;
export const OG_IMAGE_ALT =
  "QuackType — Free WPM Typing Game & Live 4-Player Duck Races";

export interface PageMetadataOptions {
  title: string;
  description: string;
  path: string;
  robots?: Metadata["robots"];
}

export function buildCanonicalUrl(path: string): string {
  if (!path || path === "/") {
    return `${SITE_ORIGIN}/`;
  }
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${SITE_ORIGIN}${normalized}`;
}

/**
 * Builds consistent Next.js page metadata with a self-referencing canonical URL,
 * Open Graph tags (including 1200x630 og:image), and Twitter summary_large_image card.
 */
export function buildPageMetadata({
  title,
  description,
  path,
  robots,
}: PageMetadataOptions): Metadata {
  const canonical = buildCanonicalUrl(path);

  return {
    title,
    description,
    alternates: {
      canonical,
    },
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: "QuackType",
      type: "website",
      images: [
        {
          url: OG_IMAGE_URL,
          width: OG_IMAGE_WIDTH,
          height: OG_IMAGE_HEIGHT,
          alt: OG_IMAGE_ALT,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [OG_IMAGE_URL],
    },
    ...(robots ? { robots } : {}),
  };
}
