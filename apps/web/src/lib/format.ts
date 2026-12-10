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

const MEMBER_SINCE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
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

/** Formats a `"YYYY-MM"` UTC member-since string (e.g. `"2026-12"` -> `"Dec 2026"`). */
export function formatMemberSince(yearMonth: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) {
    return "—";
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    return "—";
  }
  return MEMBER_SINCE_FORMATTER.format(new Date(Date.UTC(year, month - 1, 1)));
}

/**
 * Extracts the underlying user ID for an authenticated multiplayer participant,
 * returning `null` for guests and bots.
 */
export function extractPublicPlayerUserId(player: {
  playerId: string;
  isGuest: boolean;
  role: string;
}): string | null {
  if (
    player.isGuest ||
    player.role === "bot" ||
    !player.playerId.startsWith("user:") ||
    player.playerId.length <= 5
  ) {
    return null;
  }
  return player.playerId.slice("user:".length);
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
