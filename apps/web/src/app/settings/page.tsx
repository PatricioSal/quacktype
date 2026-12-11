import type { Metadata } from "next";
import { LayoutCustomizer } from "@/components/LayoutCustomizer";
import { PageBreadcrumbs, RelatedPages } from "@/components/RelatedPages";
import { VisualSettingsPanel } from "@/components/VisualSettingsPanel";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Typing Themes, Caret & Duck Locker Settings — QuackType",
  description:
    "QuackType Settings lets you customize typing themes, fonts, caret styles, sound packs, and theme-independent duck cosmetics.",
  path: "/settings",
});

export default function SettingsPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-10 sm:px-6">
      <PageBreadcrumbs
        items={[{ label: "Home", href: "/" }, { label: "Settings" }]}
      />

      <header className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)]">
          Settings
        </h1>
        <p className="text-sm text-[var(--muted)]">
          QuackType Settings is where you customize your typing theme, font,
          caret style, sound packs, and duck cosmetics. Guest preferences save
          locally, and signed-in accounts sync automatically.
        </p>
      </header>

      <VisualSettingsPanel />
      <LayoutCustomizer />

      <RelatedPages
        links={[
          {
            href: "/",
            title: "Test Settings in Solo",
            description:
              "Jump straight back to the typing arena with your updated theme.",
          },
          {
            href: "/multiplayer",
            title: "Show Off in Duck Races",
            description:
              "Bring your custom duck into live 4-player WebSocket lobbies.",
          },
          {
            href: "/profile",
            title: "Check Cyber Duck Unlock",
            description:
              "Reach 150 WPM on a ranked run to unlock the free Cyber Duck.",
          },
          {
            href: "/support",
            title: "Optional Supporter Pack",
            description:
              "Unlock custom color palettes, modular layouts, and sound packs.",
          },
        ]}
      />
    </main>
  );
}
