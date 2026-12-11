import { describe, expect, it } from "vitest";
import * as SettingsExports from "../settings";
import {
  BUILT_IN_LAYOUT_PRESETS,
  CaretStyleSchema,
  CustomThemePaletteSchema,
  DEFAULT_CUSTOM_THEME,
  DEFAULT_DUCK_COSMETICS,
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_VISUAL_SETTINGS,
  DisplayNameSchema,
  DuckAccessorySchema,
  DuckCosmeticsSchema,
  DuckFinishSchema,
  DuckFrameSchema,
  DuckTrailSchema,
  FontFamilySchema,
  FontSizeSchema,
  GuestIdentitySchema,
  LayoutConfigSchema,
  LayoutPresetIdSchema,
  PlanSchema,
  SoundPackSchema,
  THEMES,
  ThemeIdSchema,
  UserRoleSchema,
  VisualSettingsSchema,
  computeContrastRatio,
  deriveCustomThemeTokens,
  getDeterministicDuck,
  hasProAccess,
  hasUnauthorizedSupporterVisuals,
  isSupporterAccessory,
  isSupporterFinish,
  isSupporterFrame,
  isSupporterSoundPack,
  isSupporterTrail,
  matchesBuiltInPreset,
  resolveDisplayedBadge,
  resolveDuckCosmetics,
  sanitizeDuckForEntitlement,
  sanitizeVisualSettingsForEntitlement,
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

  it("validates optional showRivalCursors as a free visual setting", () => {
    expect(
      VisualSettingsSchema.parse({
        ...DEFAULT_VISUAL_SETTINGS,
        showRivalCursors: false,
      }).showRivalCursors,
    ).toBe(false);
    expect(
      VisualSettingsSchema.parse({
        ...DEFAULT_VISUAL_SETTINGS,
        showRivalCursors: true,
      }).showRivalCursors,
    ).toBe(true);
    expect(
      VisualSettingsSchema.safeParse({
        ...DEFAULT_VISUAL_SETTINGS,
        showRivalCursors: "no",
      }).success,
    ).toBe(false);

    expect(
      hasUnauthorizedSupporterVisuals(
        { ...DEFAULT_VISUAL_SETTINGS, showRivalCursors: false },
        false,
      ),
    ).toBe(false);
    expect(
      sanitizeVisualSettingsForEntitlement(
        { ...DEFAULT_VISUAL_SETTINGS, showRivalCursors: false },
        { isPro: false, cyberDuckUnlocked: false },
      ).showRivalCursors,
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

describe("Supporter themes, cosmetics, sound packs, and badge helpers", () => {
  it("validates CustomThemePaletteSchema, derives secondary tokens, and computes contrast", () => {
    expect(ThemeIdSchema.parse("custom")).toBe("custom");
    const valid = CustomThemePaletteSchema.parse(DEFAULT_CUSTOM_THEME);
    const derived = deriveCustomThemeTokens(valid);
    expect(derived.surfaceAlt).toMatch(/^#[0-9a-f]{6}$/i);
    expect(derived.border).toMatch(/^#[0-9a-f]{6}$/i);
    expect(derived.muted).toMatch(/^#[0-9a-f]{6}$/i);
    expect(derived.accentSecondary).toMatch(/^#[0-9a-f]{6}$/i);

    expect(computeContrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(computeContrastRatio("#111111", "#121212")).toBeLessThan(1.5);
  });

  it("identifies supporter cosmetics/sounds and allows free Quack Easter egg", () => {
    expect(isSupporterFinish("royal-obsidian")).toBe(true);
    expect(isSupporterFinish("iridescent-holo")).toBe(true);
    expect(isSupporterFinish("mallard-teal")).toBe(false);
    expect(isSupporterAccessory("golden-top-hat")).toBe(true);
    expect(isSupporterAccessory("crown")).toBe(false);
    expect(isSupporterTrail("gold-stardust")).toBe(true);
    expect(isSupporterTrail("sparks")).toBe(false);
    expect(DuckFrameSchema.parse("supporter-gold")).toBe("supporter-gold");
    expect(isSupporterFrame("supporter-holo")).toBe(true);
    expect(isSupporterFrame("default")).toBe(false);
    expect(SoundPackSchema.parse("quack")).toBe("quack");
    expect(isSupporterSoundPack("thocky")).toBe(true);
    expect(isSupporterSoundPack("quack")).toBe(false);

    expect(
      hasUnauthorizedSupporterVisuals(
        { ...DEFAULT_VISUAL_SETTINGS, theme: "custom" },
        false,
      ),
    ).toBe(true);
    expect(
      hasUnauthorizedSupporterVisuals(
        {
          ...DEFAULT_VISUAL_SETTINGS,
          quackUnlocked: true,
          soundPack: "quack",
        },
        false,
      ),
    ).toBe(false);
    expect(
      hasUnauthorizedSupporterVisuals(
        {
          ...DEFAULT_VISUAL_SETTINGS,
          theme: "custom",
          soundPack: "typewriter",
          duck: {
            finish: "royal-obsidian",
            accessory: "golden-top-hat",
            trail: "gold-stardust",
            frame: "supporter-gold",
          },
        },
        true,
      ),
    ).toBe(false);
  });

  it("sanitizes ducks and visual settings cleanly on downgrade", () => {
    const sanitizedDuck = sanitizeDuckForEntitlement(
      {
        finish: "iridescent-holo",
        accessory: "golden-top-hat",
        trail: "gold-stardust",
        frame: "supporter-holo",
      },
      { isPro: false, cyberDuckUnlocked: false },
    );
    expect(sanitizedDuck).toEqual({
      finish: "mallard-teal",
      accessory: "shades",
      trail: "minimal-line",
    });

    const sanitizedVisual = sanitizeVisualSettingsForEntitlement(
      {
        ...DEFAULT_VISUAL_SETTINGS,
        theme: "custom",
        soundPack: "thocky",
        quackUnlocked: true,
        duck: {
          finish: "royal-obsidian",
          accessory: "golden-top-hat",
          trail: "gold-stardust",
          frame: "supporter-gold",
        },
      },
      { isPro: false, cyberDuckUnlocked: false },
    );
    expect(sanitizedVisual.theme).toBe("obsidian");
    expect(sanitizedVisual.soundPack).toBe("classic");
    expect(sanitizedVisual.quackUnlocked).toBe(true);
    expect(sanitizedVisual.duck).toEqual({
      finish: "mallard-teal",
      accessory: "shades",
      trail: "minimal-line",
    });
  });

  it("resolves displayed badges without allowing spoofing", () => {
    expect(
      resolveDisplayedBadge({ plan: "free", role: "user", isDonor: false }),
    ).toBeNull();
    expect(
      resolveDisplayedBadge({ plan: "free", role: "user", isDonor: true }),
    ).toBe("donor");
    expect(
      resolveDisplayedBadge({ plan: "pro", role: "user", isDonor: true }),
    ).toBe("supporter");
    expect(
      resolveDisplayedBadge({
        plan: "pro",
        role: "user",
        isDonor: true,
        preference: "donor",
      }),
    ).toBe("donor");
    expect(
      resolveDisplayedBadge({
        plan: "pro",
        role: "user",
        isDonor: true,
        preference: "hidden",
      }),
    ).toBeNull();
    expect(
      resolveDisplayedBadge({
        plan: "free",
        role: "user",
        isDonor: false,
        preference: "supporter",
      }),
    ).toBeNull();
    expect(
      resolveDisplayedBadge({
        plan: "free",
        role: "admin",
        isDonor: false,
        preference: "supporter",
      }),
    ).toBe("supporter");
  });
});
