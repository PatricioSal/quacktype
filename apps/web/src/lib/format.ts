import type { Difficulty, MatchMode } from "@typing-game/shared";

export const DIFFICULTY_OPTIONS: readonly {
  id: Difficulty;
  label: string;
  hint: string;
}[] = [
  { id: "easy", label: "Easy", hint: "30 words" },
  { id: "medium", label: "Medium", hint: "45 words" },
  { id: "hard", label: "Hard", hint: "Passage" },
];

export const MODE_OPTIONS: readonly { id: MatchMode; label: string }[] = [
  { id: "single", label: "Solo" },
  { id: "multiplayer", label: "Multiplayer" },
];

const DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

/** Formats net/gross WPM stored in tenths (e.g. `1124` -> `"112.4"`). */
export function formatWpm(wpmTenths: number): string {
  return (wpmTenths / 10).toFixed(1);
}

/** Formats accuracy stored in basis points (e.g. `9850` -> `"98.5%"`). */
export function formatAccuracy(accuracyBps: number): string {
  return `${(accuracyBps / 100).toFixed(1)}%`;
}

/** Formats duration in milliseconds as seconds with one decimal (e.g. `18400` -> `"18.4s"`). */
export function formatDurationSeconds(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(1)}s`;
}

/** Formats an ISO timestamp for UI display, returning `"—"` when invalid. */
export function formatDate(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return "—";
  }
  return DATE_FORMATTER.format(parsed);
}

/** Maps a difficulty id to its human-readable display label. */
export function getDifficultyLabel(difficulty: Difficulty): string {
  return (
    DIFFICULTY_OPTIONS.find((item) => item.id === difficulty)?.label ??
    difficulty
  );
}

/** Maps a match mode id to its human-readable display label. */
export function getModeLabel(mode: MatchMode): string {
  return MODE_OPTIONS.find((item) => item.id === mode)?.label ?? mode;
}
