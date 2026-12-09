import { describe, expect, it } from "vitest";
import * as SettingsExports from "../settings";
import {
  BUILT_IN_LAYOUT_PRESETS,
  CaretStyleSchema,
  DEFAULT_DUCK_COSMETICS,
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_VISUAL_SETTINGS,
  DisplayNameSchema,
  DuckAccessorySchema,
  DuckCosmeticsSchema,
  DuckFinishSchema,
  DuckTrailSchema,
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
  getDeterministicDuck,
  hasProAccess,
  matchesBuiltInPreset,
  resolveDuckCosmetics,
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
      "accentSecondary",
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

  it("omits deferred CustomLayoutPresetSchema and CustomPresetsArraySchema", () => {
    expect("CustomLayoutPresetSchema" in SettingsExports).toBe(false);
    expect("CustomPresetsArraySchema" in SettingsExports).toBe(false);
  });

  it("matchesBuiltInPreset accepts exact minimal/arena presets and rejects custom or modified fields", () => {
    expect(matchesBuiltInPreset(BUILT_IN_LAYOUT_PRESETS.minimal)).toBe(true);
    expect(matchesBuiltInPreset(BUILT_IN_LAYOUT_PRESETS.arena)).toBe(true);
    expect(
      matchesBuiltInPreset({
        ...BUILT_IN_LAYOUT_PRESETS.minimal,
        presetId: "custom",
      }),
    ).toBe(false);
    expect(
      matchesBuiltInPreset({
        ...BUILT_IN_LAYOUT_PRESETS.minimal,
        typingBoxWidth: "narrow",
      }),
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

describe("DuckCosmeticsSchema and helpers", () => {
  it("validates finishes, accessories, trails, and optional VisualSettings.duck", () => {
    expect(DuckFinishSchema.parse("mallard-teal")).toBe("mallard-teal");
    expect(DuckFinishSchema.parse("cyber-duck")).toBe("cyber-duck");
    expect(DuckFinishSchema.safeParse("neon-duck").success).toBe(false);

    expect(DuckAccessorySchema.parse("wizard-hat")).toBe("wizard-hat");
    expect(DuckAccessorySchema.safeParse("jetpack").success).toBe(false);

    expect(DuckTrailSchema.parse("sparks")).toBe("sparks");
    expect(DuckTrailSchema.safeParse("rainbow").success).toBe(false);

    const validDuck = {
      finish: "classic-gold",
      accessory: "crown",
      trail: "subtle-ripple",
    } as const;
    expect(DuckCosmeticsSchema.parse(validDuck)).toEqual(validDuck);

    expect(
      VisualSettingsSchema.parse({
        ...DEFAULT_VISUAL_SETTINGS,
        duck: validDuck,
      }).duck,
    ).toEqual(validDuck);
  });

  it("resolves nullish ducks to defaults and produces deterministic fallback ducks", () => {
    expect(resolveDuckCosmetics(undefined)).toEqual(DEFAULT_DUCK_COSMETICS);
    expect(resolveDuckCosmetics(null)).toEqual(DEFAULT_DUCK_COSMETICS);
    expect(
      resolveDuckCosmetics({
        finish: "coral",
        accessory: "beanie",
        trail: "sparks",
      }),
    ).toEqual({
      finish: "coral",
      accessory: "beanie",
      trail: "sparks",
    });

    const duckA = getDeterministicDuck("user-123");
    const duckB = getDeterministicDuck("user-123");
    expect(duckA).toEqual(duckB);
    expect(DuckCosmeticsSchema.safeParse(duckA).success).toBe(true);
  });
});
