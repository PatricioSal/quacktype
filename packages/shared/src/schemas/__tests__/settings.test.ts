import { describe, expect, it } from "vitest";
import {
  BUILT_IN_LAYOUT_PRESETS,
  CaretStyleSchema,
  CustomLayoutPresetSchema,
  CustomPresetsArraySchema,
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_VISUAL_SETTINGS,
  DisplayNameSchema,
  FontFamilySchema,
  FontSizeSchema,
  GuestIdentitySchema,
  LayoutConfigSchema,
  LayoutPresetIdSchema,
  PlanSchema,
  THEMES,
  ThemeIdSchema,
  UserRoleSchema,
  VisualSettingsSchema,
  hasProAccess,
} from "../settings";

describe("Theme registry and schemas", () => {
  it("supports all 5 curated theme IDs", () => {
    const ids = ["obsidian", "paper", "nord", "terminal", "warm-sand"] as const;
    for (const id of ids) {
      expect(ThemeIdSchema.parse(id)).toBe(id);
    }
    expect(ThemeIdSchema.safeParse("neon-purple").success).toBe(false);
    expect(Object.keys(THEMES).sort()).toEqual([...ids].sort());
  });

  it("defines complete non-empty CSS color tokens for every theme", () => {
    const requiredKeys = [
      "name",
      "bg",
      "surface",
      "surfaceAlt",
      "border",
      "text",
      "muted",
      "accent",
      "error",
      "caret",
    ] as const;

    for (const palette of Object.values(THEMES)) {
      for (const key of requiredKeys) {
        expect(typeof palette[key]).toBe("string");
        expect(palette[key].trim().length).toBeGreaterThan(0);
      }
    }
  });
});

describe("VisualSettingsSchema", () => {
  it("parses DEFAULT_VISUAL_SETTINGS and matches exact spec defaults", () => {
    const parsed = VisualSettingsSchema.parse(DEFAULT_VISUAL_SETTINGS);
    expect(parsed).toEqual({
      theme: "obsidian",
      fontFamily: "jetbrains-mono",
      fontSize: "md",
      caretStyle: "bar",
      smoothCaret: true,
      showLiveWpm: true,
      showLiveAccuracy: true,
      soundEnabled: false,
    });
  });

  it("validates fontFamily, fontSize, and caretStyle enums", () => {
    expect(FontFamilySchema.parse("fira-code")).toBe("fira-code");
    expect(FontFamilySchema.parse("inter")).toBe("inter");
    expect(FontFamilySchema.safeParse("comic-sans").success).toBe(false);

    expect(FontSizeSchema.parse("sm")).toBe("sm");
    expect(FontSizeSchema.parse("lg")).toBe("lg");
    expect(FontSizeSchema.safeParse("xl").success).toBe(false);

    expect(CaretStyleSchema.parse("block")).toBe("block");
    expect(CaretStyleSchema.parse("underline")).toBe("underline");
    expect(CaretStyleSchema.safeParse("beam").success).toBe(false);
  });

  it("rejects invalid theme or non-boolean toggles", () => {
    expect(
      VisualSettingsSchema.safeParse({
        ...DEFAULT_VISUAL_SETTINGS,
        theme: "unknown",
      }).success,
    ).toBe(false);

    expect(
      VisualSettingsSchema.safeParse({
        ...DEFAULT_VISUAL_SETTINGS,
        smoothCaret: "yes",
      }).success,
    ).toBe(false);
  });
});

describe("LayoutConfigSchema and presets", () => {
  it("validates LayoutPresetIdSchema values", () => {
    expect(LayoutPresetIdSchema.parse("minimal")).toBe("minimal");
    expect(LayoutPresetIdSchema.parse("arena")).toBe("arena");
    expect(LayoutPresetIdSchema.parse("custom")).toBe("custom");
    expect(LayoutPresetIdSchema.safeParse("pro-grid").success).toBe(false);
  });

  it("validates BUILT_IN_LAYOUT_PRESETS.minimal and .arena as distinct valid layouts", () => {
    const minimal = LayoutConfigSchema.parse(BUILT_IN_LAYOUT_PRESETS.minimal);
    const arena = LayoutConfigSchema.parse(BUILT_IN_LAYOUT_PRESETS.arena);

    expect(minimal.presetId).toBe("minimal");
    expect(arena.presetId).toBe("arena");
    expect(minimal).not.toEqual(arena);
    expect(LayoutConfigSchema.parse(DEFAULT_LAYOUT_CONFIG)).toEqual(minimal);
  });

  it("accepts up to 5 custom presets and rejects 6", () => {
    const makePreset = (index: number) =>
      CustomLayoutPresetSchema.parse({
        name: `Preset ${index}`,
        config: {
          ...DEFAULT_LAYOUT_CONFIG,
          presetId: "custom",
        },
      });

    const fivePresets = Array.from({ length: 5 }, (_, i) => makePreset(i + 1));
    expect(CustomPresetsArraySchema.parse(fivePresets)).toHaveLength(5);

    const sixPresets = Array.from({ length: 6 }, (_, i) => makePreset(i + 1));
    expect(CustomPresetsArraySchema.safeParse(sixPresets).success).toBe(false);
  });

  it("rejects custom preset with blank name", () => {
    expect(
      CustomLayoutPresetSchema.safeParse({
        name: "   ",
        config: { ...DEFAULT_LAYOUT_CONFIG, presetId: "custom" },
      }).success,
    ).toBe(false);
  });
});

describe("Guest identity and plan schemas", () => {
  it("validates and trims DisplayNameSchema", () => {
    expect(DisplayNameSchema.parse("Alex_99")).toBe("Alex_99");
    expect(DisplayNameSchema.parse("  Guest-4821  ")).toBe("Guest-4821");
    expect(DisplayNameSchema.parse("Two Words")).toBe("Two Words");
    expect(DisplayNameSchema.parse(`  ${"a".repeat(20)}  `)).toBe("a".repeat(20));

    expect(DisplayNameSchema.safeParse("  ").success).toBe(false);
    expect(DisplayNameSchema.safeParse("a").success).toBe(false);
    expect(DisplayNameSchema.safeParse("   a   ").success).toBe(false);
    expect(DisplayNameSchema.safeParse("a".repeat(21)).success).toBe(false);
    expect(DisplayNameSchema.safeParse("bad<script>").success).toBe(false);
  });

  it("validates GuestIdentitySchema with UUID guestId and valid displayName", () => {
    const valid = {
      guestId: "550e8400-e29b-41d4-a716-446655440000",
      displayName: "  Guest-4821 ",
    };
    expect(GuestIdentitySchema.parse(valid)).toEqual({
      guestId: "550e8400-e29b-41d4-a716-446655440000",
      displayName: "Guest-4821",
    });

    expect(
      GuestIdentitySchema.safeParse({
        guestId: "not-a-uuid",
        displayName: "Guest-4821",
      }).success,
    ).toBe(false);
  });

  it("validates PlanSchema", () => {
    expect(PlanSchema.parse("free")).toBe("free");
    expect(PlanSchema.parse("pro")).toBe("pro");
    expect(PlanSchema.safeParse("enterprise").success).toBe(false);
  });

  it("validates UserRoleSchema and evaluates hasProAccess across plan and role combinations", () => {
    expect(UserRoleSchema.parse("user")).toBe("user");
    expect(UserRoleSchema.parse("admin")).toBe("admin");
    expect(UserRoleSchema.safeParse("moderator").success).toBe(false);

    expect(hasProAccess(null)).toBe(false);
    expect(hasProAccess(undefined)).toBe(false);
    expect(hasProAccess({ plan: "free", role: "user" })).toBe(false);
    expect(hasProAccess({ plan: "pro", role: "user" })).toBe(true);
    expect(hasProAccess({ plan: "free", role: "admin" })).toBe(true);
    expect(hasProAccess({ plan: "pro", role: "admin" })).toBe(true);
  });
});
