import { SHARED_VERSION } from "@typing-game/shared";

export default function HomePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-8">
      <h1 className="text-2xl font-semibold tracking-tight">Typing Arena</h1>
      <p className="mt-2 text-sm opacity-70">Engine v{SHARED_VERSION}</p>
    </main>
  );
}
