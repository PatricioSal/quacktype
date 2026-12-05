import { SHARED_VERSION } from "@typing-game/shared";
import { TypingArena } from "@/components/TypingArena";

export default function HomePage() {
  return (
    <main className="mx-auto flex w-full flex-1 flex-col items-center justify-center px-4 py-10 sm:px-6 sm:py-14">
      <h1 className="sr-only">Typing Arena</h1>
      <TypingArena />
      <footer className="mt-10 text-center text-xs text-[var(--muted)]">
        Solo Passage Sprint · Engine v{SHARED_VERSION}
      </footer>
    </main>
  );
}
