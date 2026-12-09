import type { Metadata } from "next";
import { LayoutCustomizer } from "@/components/LayoutCustomizer";
import { VisualSettingsPanel } from "@/components/VisualSettingsPanel";

export const metadata: Metadata = {
  title: "Settings — QuackType",
  description:
    "Customize page themes, typography, caret style, your theme-independent duck, audio feedback, and modular arena layouts.",
};

export default function SettingsPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-10 sm:px-6">
      <header className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)]">
          Settings
        </h1>
        <p className="text-sm text-[var(--muted)]">
          Preferences / Interface &amp; Duck Customization
        </p>
      </header>

      <VisualSettingsPanel />
      <LayoutCustomizer />
    </main>
  );
}
