import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BUILT_IN_LAYOUT_PRESETS,
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_VISUAL_SETTINGS,
  GuestIdentitySchema,
  LayoutConfigSchema,
  VisualSettingsSchema,
} from "@typing-game/shared";
import {
  STORAGE_KEYS,
  loadGuestIdentity,
  loadLayoutConfig,
  loadVisualSettings,
  saveGuestDisplayName,
  saveLayoutConfig,
  saveVisualSettings,
} from "../storage";

describe("client storage", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  describe("guest identity", () => {
    it("initializes a valid UUIDv4 guestId and Guest-XXXX displayName when localStorage is empty and persists it", () => {
      const first = loadGuestIdentity();

      expect(GuestIdentitySchema.safeParse(first).success).toBe(true);
      expect(first.displayName).toMatch(/^Guest-[A-Za-z0-9]{4}$/);

      const second = loadGuestIdentity();
      expect(second).toEqual(first);
    });

    it("validates displayName via DisplayNameSchema and persists updated name while keeping guestId", () => {
      const initial = loadGuestIdentity();
      const updated = saveGuestDisplayName("  SpeedRacer_99  ");

      expect(updated.guestId).toBe(initial.guestId);
      expect(updated.displayName).toBe("SpeedRacer_99");
      expect(loadGuestIdentity()).toEqual(updated);

      expect(() => saveGuestDisplayName("a")).toThrow();
      expect(() => saveGuestDisplayName("bad@name!")).toThrow();
      expect(loadGuestIdentity()).toEqual(updated);
    });

    it("recovers silently to a fresh valid GuestIdentity when localStorage has malformed JSON or invalid schema", () => {
      localStorage.setItem(STORAGE_KEYS.guest, "{bad json");
      const fromMalformed = loadGuestIdentity();
      expect(GuestIdentitySchema.safeParse(fromMalformed).success).toBe(true);

      localStorage.setItem(
        STORAGE_KEYS.guest,
        JSON.stringify({ guestId: "not-a-uuid", displayName: "!" }),
      );
      const fromInvalidSchema = loadGuestIdentity();
      expect(GuestIdentitySchema.safeParse(fromInvalidSchema).success).toBe(true);
      expect(fromInvalidSchema.displayName).toMatch(/^Guest-[A-Za-z0-9]{4}$/);
    });
  });

  describe("visual settings", () => {
    it("returns DEFAULT_VISUAL_SETTINGS when empty and round-trips valid settings", () => {
      expect(loadVisualSettings()).toEqual(DEFAULT_VISUAL_SETTINGS);

      const custom = {
        ...DEFAULT_VISUAL_SETTINGS,
        theme: "nord" as const,
        fontFamily: "fira-code" as const,
        fontSize: "lg" as const,
        caretStyle: "underline" as const,
        soundEnabled: true,
      };
      saveVisualSettings(custom);

      const loaded = loadVisualSettings();
      expect(loaded).toEqual(custom);
      expect(VisualSettingsSchema.safeParse(loaded).success).toBe(true);
    });

    it("recovers silently to DEFAULT_VISUAL_SETTINGS on malformed JSON or invalid schema fields", () => {
      localStorage.setItem(STORAGE_KEYS.visual, "{bad json");
      expect(loadVisualSettings()).toEqual(DEFAULT_VISUAL_SETTINGS);

      localStorage.setItem(
        STORAGE_KEYS.visual,
        JSON.stringify({ ...DEFAULT_VISUAL_SETTINGS, theme: "nonexistent" }),
      );
      expect(loadVisualSettings()).toEqual(DEFAULT_VISUAL_SETTINGS);

      localStorage.setItem(
        STORAGE_KEYS.visual,
        JSON.stringify({ theme: "paper" }),
      );
      expect(loadVisualSettings()).toEqual(DEFAULT_VISUAL_SETTINGS);
    });
  });

  describe("layout config", () => {
    it("returns DEFAULT_LAYOUT_CONFIG when empty and round-trips valid layouts", () => {
      expect(loadLayoutConfig()).toEqual(DEFAULT_LAYOUT_CONFIG);

      saveLayoutConfig(BUILT_IN_LAYOUT_PRESETS.arena);
      const loaded = loadLayoutConfig();
      expect(loaded).toEqual(BUILT_IN_LAYOUT_PRESETS.arena);
      expect(LayoutConfigSchema.safeParse(loaded).success).toBe(true);
    });

    it("recovers silently to DEFAULT_LAYOUT_CONFIG on malformed JSON or invalid enum values", () => {
      localStorage.setItem(STORAGE_KEYS.layout, "{bad json");
      expect(loadLayoutConfig()).toEqual(DEFAULT_LAYOUT_CONFIG);

      localStorage.setItem(
        STORAGE_KEYS.layout,
        JSON.stringify({ ...DEFAULT_LAYOUT_CONFIG, typingBoxWidth: "huge" }),
      );
      expect(loadLayoutConfig()).toEqual(DEFAULT_LAYOUT_CONFIG);
    });
  });

  describe("unavailable storage resilience", () => {
    it("does not throw when localStorage throws SecurityError", () => {
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("SecurityError");
      });
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("QuotaExceededError");
      });

      expect(() => loadGuestIdentity()).not.toThrow();
      expect(() => loadVisualSettings()).not.toThrow();
      expect(() => loadLayoutConfig()).not.toThrow();
      expect(() => saveVisualSettings(DEFAULT_VISUAL_SETTINGS)).not.toThrow();
      expect(() => saveLayoutConfig(DEFAULT_LAYOUT_CONFIG)).not.toThrow();
    });
  });
});
