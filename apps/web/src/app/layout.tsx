import type { Metadata } from "next";
import { connection } from "next/server";
import { Fira_Code, Inter, JetBrains_Mono } from "next/font/google";
import { ActiveRoomHost } from "@/components/ActiveRoomHost";
import { ActiveRoomProvider } from "@/components/ActiveRoomProvider";
import { AppFooter } from "@/components/AppFooter";
import { AppNav } from "@/components/AppNav";
import { PreferencesProvider } from "@/components/PreferencesProvider";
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
  metadataBase: new URL("https://quacktype.com"),
  title: "QuackType — Competitive Typing & Duck Races",
  description:
    "Fast, keyboard-first competitive typing sprints pairing distraction-free solo practice with live 4-player duck races, Pacer Bot, and Duck Locker cosmetics.",
  openGraph: {
    title: "QuackType — Competitive Typing & Duck Races",
    description:
      "Distraction-free solo typing sprints, live 4-player duck races, and theme-independent duck cosmetics.",
    url: "https://quacktype.com",
    siteName: "QuackType",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "QuackType — Competitive Typing & Duck Races",
    description:
      "Fast, keyboard-first competitive typing sprints and live 4-player duck races.",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await connection();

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
        <PreferencesProvider>
          <ActiveRoomProvider>
            <div className="flex min-h-screen flex-col">
              <AppNav />
              <div className="flex-1">
                {children}
                <ActiveRoomHost />
              </div>
              <AppFooter />
            </div>
          </ActiveRoomProvider>
        </PreferencesProvider>
      </body>
    </html>
  );
}
