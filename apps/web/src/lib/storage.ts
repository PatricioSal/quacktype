import {
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_VISUAL_SETTINGS,
  DisplayNameSchema,
  GuestIdentitySchema,
  LayoutConfigSchema,
  VisualSettingsSchema,
  type GuestIdentity,
  type LayoutConfig,
  type VisualSettings,
} from "@typing-game/shared";

interface SafeParseSchema<T> {
  safeParse(data: unknown): { success: true; data: T } | { success: false };
}

export const STORAGE_KEYS = {
  guest: "typing-arena:guest",
  visual: "typing-arena:visual",
  layout: "typing-arena:layout",
} as const;

const GUEST_SUFFIX_ALPHABET = "0123456789ABCDEFGHJKLMNPQRSTUVWXYZ";

function getStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function safeGetItem(key: string): string | null {
  const storage = getStorage();
  if (!storage) {
    return null;
  }
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(key: string, value: string): void {
  const storage = getStorage();
  if (!storage) {
    return;
  }
  try {
    storage.setItem(key, value);
  } catch {
    // Ignore storage quota or security errors so typing never breaks.
  }
}

function loadFromStorage<T>(key: string, schema: SafeParseSchema<T>): T | null {
  const raw = safeGetItem(key);
  if (raw === null) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = schema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

function generateUuidV4(): string {
  if (typeof crypto !== "undefined") {
    if (typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    if (typeof crypto.getRandomValues === "function") {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
      bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"));
      return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10, 16).join("")}`;
    }
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function generateGuestSuffix(): string {
  let suffix = "";
  for (let i = 0; i < 4; i += 1) {
    const idx = Math.floor(Math.random() * GUEST_SUFFIX_ALPHABET.length);
    suffix += GUEST_SUFFIX_ALPHABET[idx] ?? "0";
  }
  return suffix;
}

function createFreshGuestIdentity(): GuestIdentity {
  return {
    guestId: generateUuidV4(),
    displayName: `Guest-${generateGuestSuffix()}`,
  };
}

/**
 * Loads the persisted guest identity or initializes a fresh UUIDv4 + `Guest-XXXX` identity.
 */
export function loadGuestIdentity(): GuestIdentity {
  const existing = loadFromStorage(STORAGE_KEYS.guest, GuestIdentitySchema);
  if (existing) {
    return existing;
  }
  const fresh = createFreshGuestIdentity();
  safeSetItem(STORAGE_KEYS.guest, JSON.stringify(fresh));
  return fresh;
}

/**
 * Generates and persists a fresh `Guest-XXXX` identity (e.g., on sign-out).
 */
export function resetGuestIdentity(): GuestIdentity {
  const fresh = createFreshGuestIdentity();
  safeSetItem(STORAGE_KEYS.guest, JSON.stringify(fresh));
  return fresh;
}

/**
 * Validates and persists an updated guest display name while preserving `guestId`.
 */
export function saveGuestDisplayName(name: string): GuestIdentity {
  const displayName = DisplayNameSchema.parse(name);
  const current = loadGuestIdentity();
  const updated: GuestIdentity = {
    guestId: current.guestId,
    displayName,
  };
  safeSetItem(STORAGE_KEYS.guest, JSON.stringify(updated));
  return updated;
}

/**
 * Loads persisted visual settings, falling back silently to `DEFAULT_VISUAL_SETTINGS`.
 */
export function loadVisualSettings(): VisualSettings {
  return (
    loadFromStorage(STORAGE_KEYS.visual, VisualSettingsSchema) ?? {
      ...DEFAULT_VISUAL_SETTINGS,
    }
  );
}

/**
 * Validates and persists visual settings to `localStorage`.
 */
export function saveVisualSettings(settings: VisualSettings): void {
  const valid = VisualSettingsSchema.parse(settings);
  safeSetItem(STORAGE_KEYS.visual, JSON.stringify(valid));
}

/**
 * Loads persisted layout configuration, falling back silently to `DEFAULT_LAYOUT_CONFIG`.
 */
export function loadLayoutConfig(): LayoutConfig {
  return (
    loadFromStorage(STORAGE_KEYS.layout, LayoutConfigSchema) ?? {
      ...DEFAULT_LAYOUT_CONFIG,
    }
  );
}

/**
 * Validates and persists layout configuration to `localStorage`.
 */
export function saveLayoutConfig(layout: LayoutConfig): void {
  const valid = LayoutConfigSchema.parse(layout);
  safeSetItem(STORAGE_KEYS.layout, JSON.stringify(valid));
}
