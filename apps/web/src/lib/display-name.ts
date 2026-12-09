export const DEFAULT_PLAYER_DISPLAY_NAME = "Player";

/**
 * Resolves a user's public display name from `displayName` -> `name` -> `"Player"`,
 * never falling back to email addresses.
 */
export function resolveDisplayName(
  displayName: string | null | undefined,
  name?: string | null,
): string {
  if (typeof displayName === "string") {
    const trimmedDisplay = displayName.trim();
    if (trimmedDisplay.length > 0) {
      return trimmedDisplay;
    }
  }
  if (typeof name === "string") {
    const trimmedName = name.trim();
    if (trimmedName.length > 0) {
      return trimmedName;
    }
  }
  return DEFAULT_PLAYER_DISPLAY_NAME;
}
