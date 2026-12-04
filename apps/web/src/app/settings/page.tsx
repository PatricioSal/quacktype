import type { Metadata } from "next";
import { LayoutCustomizer } from "@/components/LayoutCustomizer";
import { VisualSettingsPanel } from "@/components/VisualSettingsPanel";

export const metadata: Metadata = {
  title: "Settings & Layout — Typing Arena",
  description:
    "Customize themes, typography, caret style, audio feedback, guest nickname, and modular arena layouts.",
};

export default function SettingsPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-10 sm:px-6">
      <header className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text)]">
          Settings &amp; Layout
        </h1>
        <p className="text-sm text-[var(--muted)]">
          Tune your visual theme, typing typography, audio feedback, and modular
          arena layout.
        </p>
      </header>

      <VisualSettingsPanel />
      <LayoutCustomizer />
    </main>
  );
}
