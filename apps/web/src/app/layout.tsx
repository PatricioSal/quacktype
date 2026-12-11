import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { Fira_Code, Inter, JetBrains_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { ActiveRoomHost } from "@/components/ActiveRoomHost";
import { ActiveRoomProvider } from "@/components/ActiveRoomProvider";
import { AppFooter } from "@/components/AppFooter";
import { AppNav } from "@/components/AppNav";
import { HeyCatchIdentitySync } from "@/components/HeyCatchIdentitySync";
import { PreferencesProvider } from "@/components/PreferencesProvider";
import { hasPublishedBlogArticles } from "@/lib/heycatch-blog";
import {
  OG_IMAGE_ALT,
  OG_IMAGE_HEIGHT,
  OG_IMAGE_URL,
  OG_IMAGE_WIDTH,
  SITE_ORIGIN,
} from "@/lib/seo";
import "./globals.css";

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

const firaCode = Fira_Code({
  subsets: ["latin"],
  variable: "--font-fira-code",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  title: "QuackType — Free WPM Typing Game & Live Duck Races",
  description:
    "QuackType is a free browser typing game for 30-word solo WPM sprints and live 4-player duck races, with no account needed.",
  alternates: {
    canonical: `${SITE_ORIGIN}/`,
  },
  openGraph: {
    title: "QuackType — Free WPM Typing Game & Live Duck Races",
    description:
      "QuackType is a free browser typing game for 30-word solo WPM sprints, live 4-player duck races, and Duck Locker cosmetics.",
    url: `${SITE_ORIGIN}/`,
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
    title: "QuackType — Free WPM Typing Game & Live Duck Races",
    description:
      "QuackType is a free browser typing game for solo WPM sprints and live 4-player duck races.",
    images: [OG_IMAGE_URL],
  },
};

const ORGANIZATION_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "QuackType",
  url: SITE_ORIGIN,
  logo: `${SITE_ORIGIN}/icon.svg`,
  // Add a 3rd+ owned social/directory profile URL (e.g., X, LinkedIn, YouTube, Product Hunt) once live.
  sameAs: [
    "https://github.com/PatricioSal/quacktype",
    "https://github.com/PatricioSal",
  ],
};

const WEB_APPLICATION_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "QuackType",
  url: "https://quacktype.com",
  description:
    "Free keyboard-first WPM typing game pairing 30-word solo sprints with live 4-player duck races, Pacer Bot, and Duck Locker cosmetics.",
  applicationCategory: "GameApplication",
  operatingSystem: "Any",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await connection();
  const isVercelDeployment = process.env.VERCEL === "1";
  const [nonce, showBlog] = await Promise.all([
    headers().then((hdrs) => hdrs.get("x-nonce") ?? undefined),
    hasPublishedBlogArticles(),
  ]);

  return (
    <html
      lang="en"
      data-theme="obsidian"
      data-font="jetbrains-mono"
      data-size="md"
      suppressHydrationWarning
      className={`${jetbrainsMono.variable} ${firaCode.variable} ${inter.variable}`}
    >
      <body className="min-h-screen antialiased">
        <script
          type="application/ld+json"
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(ORGANIZATION_JSON_LD),
          }}
        />
        <script
          type="application/ld+json"
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(WEB_APPLICATION_JSON_LD),
          }}
        />
        <PreferencesProvider>
          <HeyCatchIdentitySync />
          <ActiveRoomProvider>
            <div className="flex min-h-screen flex-col">
              <AppNav showBlog={showBlog} />
              <div className="flex-1">
                {children}
                <ActiveRoomHost />
              </div>
              <AppFooter />
            </div>
          </ActiveRoomProvider>
        </PreferencesProvider>
        {isVercelDeployment ? <Analytics /> : null}
      </body>
    </html>
  );
}
