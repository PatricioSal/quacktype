import { z } from "zod";

export const BuiltInThemeIdSchema = z.enum([
  "obsidian",
  "paper",
  "nord",
  "terminal",
  "warm-sand",
]);
export type BuiltInThemeId = z.infer<typeof BuiltInThemeIdSchema>;

export const ThemeIdSchema = z.enum([
  "obsidian",
  "paper",
  "nord",
  "terminal",
  "warm-sand",
  "custom",
]);
export type ThemeId = z.infer<typeof ThemeIdSchema>;

export const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export type HexColor = z.infer<typeof HexColorSchema>;

export const CustomThemePaletteSchema = z.object({
  bg: HexColorSchema,
  surface: HexColorSchema,
  text: HexColorSchema,
  accent: HexColorSchema,
  error: HexColorSchema,
  caret: HexColorSchema,
  surfaceAlt: HexColorSchema.optional(),
  border: HexColorSchema.optional(),
  muted: HexColorSchema.optional(),
  accentSecondary: HexColorSchema.optional(),
});
export type CustomThemePalette = z.infer<typeof CustomThemePaletteSchema>;

export interface ThemePalette {
  readonly name: string;
  readonly bg: string;
  readonly surface: string;
  readonly surfaceAlt: string;
  readonly border: string;
  readonly text: string;
  readonly muted: string;
  readonly accent: string;
  readonly accentSecondary: string;
  readonly error: string;
  readonly caret: string;
}

export const THEMES: Record<BuiltInThemeId, ThemePalette> = {
  obsidian: {
    name: "Obsidian Dark",
    bg: "#0b0d11",
    surface: "#12161d",
    surfaceAlt: "#191f2a",
    border: "#262f3f",
    text: "#e8edf5",
    muted: "#7d899d",
    accent: "#facc15",
    accentSecondary: "#2dd4bf",
    error: "#f87171",
    caret: "#facc15",
  },
  paper: {
    name: "Paper Light",
    bg: "#f8f7f4",
    surface: "#ffffff",
    surfaceAlt: "#efede8",
    border: "#dcd8cf",
    text: "#18181b",
    muted: "#71717a",
    accent: "#0f766e",
    accentSecondary: "#ca8a04",
    error: "#dc2626",
    caret: "#0f766e",
  },
  nord: {
    name: "Nord",
    bg: "#2e3440",
    surface: "#3b4252",
    surfaceAlt: "#434c5e",
    border: "#4c566a",
    text: "#eceff4",
    muted: "#9aa5b8",
    accent: "#ebcb8b",
    accentSecondary: "#88c0d0",
    error: "#bf616a",
    caret: "#ebcb8b",
  },
  terminal: {
    name: "Terminal Green",
    bg: "#090d0a",
    surface: "#101712",
    surfaceAlt: "#162119",
    border: "#213326",
    text: "#d8f3dc",
    muted: "#6c9a76",
    accent: "#4ade80",
    accentSecondary: "#2dd4bf",
    error: "#fb7185",
    caret: "#4ade80",
  },
  "warm-sand": {
    name: "Warm Sand",
    bg: "#f4efe6",
    surface: "#fbf8f3",
    surfaceAlt: "#eae2d3",
    border: "#d6cbb8",
    text: "#2c241b",
    muted: "#7b6d5a",
    accent: "#b45309",
    accentSecondary: "#0f766e",
    error: "#b91c1c",
    caret: "#b45309",
  },
};

export const DEFAULT_CUSTOM_THEME: CustomThemePalette = {
  bg: THEMES.obsidian.bg,
  surface: THEMES.obsidian.surface,
  text: THEMES.obsidian.text,
  accent: THEMES.obsidian.accent,
  error: THEMES.obsidian.error,
  caret: THEMES.obsidian.caret,
};

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return [
    Number.isFinite(r) ? r : 0,
    Number.isFinite(g) ? g : 0,
    Number.isFinite(b) ? b : 0,
  ];
}

function toHexRgb(r: number, g: number, b: number): string {
  const clamp = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, "0");
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

function mixHex(hexA: string, hexB: string, weightB: number): string {
  const [r1, g1, b1] = parseHexRgb(hexA);
  const [r2, g2, b2] = parseHexRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  return toHexRgb(
    r1 + (r2 - r1) * w,
    g1 + (g2 - g1) * w,
    b1 + (b2 - b1) * w,
  );
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex).map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.03928
      ? srgb / 12.92
      : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

/**
 * Computes the WCAG 2.1 contrast ratio between two `#rrggbb` colors.
 */
export function computeContrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Derives a complete CSS variable token set from a 6-color (or 10-color)
 * custom theme configuration.
 */
export function deriveCustomThemeTokens(
  custom: CustomThemePalette,
): Omit<ThemePalette, "name"> {
  const surfaceAlt =
    custom.surfaceAlt ?? mixHex(custom.surface, custom.text, 0.07);
  const border = custom.border ?? mixHex(custom.surface, custom.text, 0.18);
  const muted = custom.muted ?? mixHex(custom.bg, custom.text, 0.52);
  const accentSecondary =
    custom.accentSecondary ?? mixHex(custom.accent, custom.text, 0.28);

  return {
    bg: custom.bg,
    surface: custom.surface,
    surfaceAlt,
    border,
    text: custom.text,
    muted,
    accent: custom.accent,
    accentSecondary,
    error: custom.error,
    caret: custom.caret,
  };
}

/**
 * Resolves a human-friendly theme display name for built-in and custom themes.
 */
export function getThemeDisplayName(theme: ThemeId): string {
  if (theme === "custom") {
    return "Custom Theme";
  }
  return THEMES[theme].name;
}

export const CUSTOM_THEME_CSS_VARS = [
  "--bg",
  "--surface",
  "--surface-alt",
  "--border",
  "--text",
  "--muted",
  "--accent",
  "--accent-secondary",
  "--error",
  "--caret",
] as const;

export const DuckFinishSchema = z.enum([
  "mallard-teal",
  "classic-gold",
  "midnight-onyx",
  "coral",
  "sakura-pink",
  "cyber-duck",
  "royal-obsidian",
  "iridescent-holo",
]);
export type DuckFinish = z.infer<typeof DuckFinishSchema>;

export const DuckAccessorySchema = z.enum([
  "none",
  "shades",
  "crown",
  "headphones",
  "beanie",
  "wizard-hat",
  "golden-top-hat",
]);
export type DuckAccessory = z.infer<typeof DuckAccessorySchema>;

export const DuckTrailSchema = z.enum([
  "minimal-line",
  "subtle-ripple",
  "sparks",
  "gold-stardust",
]);
export type DuckTrail = z.infer<typeof DuckTrailSchema>;

export const DuckFrameSchema = z.enum([
  "default",
  "supporter-gold",
  "supporter-holo",
]);
export type DuckFrame = z.infer<typeof DuckFrameSchema>;

export const DuckCosmeticsSchema = z.object({
  finish: DuckFinishSchema,
  accessory: DuckAccessorySchema,
  trail: DuckTrailSchema,
  frame: DuckFrameSchema.optional(),
});
export type DuckCosmetics = z.infer<typeof DuckCosmeticsSchema>;

export const DEFAULT_DUCK_COSMETICS: DuckCosmetics = {
  finish: "mallard-teal",
  accessory: "shades",
  trail: "minimal-line",
};

export const CYBER_DUCK_UNLOCK_WPM_TENTHS = 1500;

export const SUPPORTER_DUCK_FINISHES = [
  "royal-obsidian",
  "iridescent-holo",
] as const satisfies readonly DuckFinish[];

export const SUPPORTER_DUCK_ACCESSORIES = [
  "golden-top-hat",
] as const satisfies readonly DuckAccessory[];

export const SUPPORTER_DUCK_TRAILS = [
  "gold-stardust",
] as const satisfies readonly DuckTrail[];

export const SUPPORTER_DUCK_FRAMES = [
  "supporter-gold",
  "supporter-holo",
] as const satisfies readonly DuckFrame[];

const STANDARD_DUCK_FINISHES: readonly DuckFinish[] = [
  "mallard-teal",
  "classic-gold",
  "midnight-onyx",
  "coral",
  "sakura-pink",
];

const STANDARD_DUCK_ACCESSORIES: readonly DuckAccessory[] = [
  "shades",
  "crown",
  "headphones",
  "beanie",
  "wizard-hat",
];

/**
 * Resolves optional or nullish duck cosmetics to a complete `DuckCosmetics` config.
 */
export function resolveDuckCosmetics(
  duck?: DuckCosmetics | null,
): DuckCosmetics {
  if (!duck) {
    return { ...DEFAULT_DUCK_COSMETICS };
  }
  const parsed = DuckCosmeticsSchema.safeParse(duck);
  return parsed.success ? parsed.data : { ...DEFAULT_DUCK_COSMETICS };
}

/**
 * Deterministically derives a distinct default duck from a player or user ID
 * when a player has not customized their own duck yet.
 */
export function getDeterministicDuck(seedId: string): DuckCosmetics {
  let hash = 2166136261;
  for (let i = 0; i < seedId.length; i += 1) {
    hash ^= seedId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const unsigned = hash >>> 0;
  const finish =
    STANDARD_DUCK_FINISHES[unsigned % STANDARD_DUCK_FINISHES.length] ??
    "mallard-teal";
  const accessory =
    STANDARD_DUCK_ACCESSORIES[(unsigned >>> 4) % STANDARD_DUCK_ACCESSORIES.length] ??
    "shades";
  return {
    finish,
    accessory,
    trail: "minimal-line",
  };
}

export const FontFamilySchema = z.enum([
  "jetbrains-mono",
  "fira-code",
  "inter",
]);
export type FontFamily = z.infer<typeof FontFamilySchema>;

export const FontSizeSchema = z.enum(["sm", "md", "lg"]);
export type FontSize = z.infer<typeof FontSizeSchema>;

export const CaretStyleSchema = z.enum(["bar", "block", "underline"]);
export type CaretStyle = z.infer<typeof CaretStyleSchema>;

export const SoundPackSchema = z.enum([
  "classic",
  "thocky",
  "tactile",
  "typewriter",
  "lofi",
  "quack",
]);
export type SoundPack = z.infer<typeof SoundPackSchema>;

export const SUPPORTER_SOUND_PACKS = [
  "thocky",
  "tactile",
  "typewriter",
  "lofi",
] as const satisfies readonly SoundPack[];

export const QUACK_UNLOCK_CLICKS = 15;

export const PlayerBadgeSchema = z.enum(["supporter", "donor"]);
export type PlayerBadge = z.infer<typeof PlayerBadgeSchema>;

export const BadgeDisplayPreferenceSchema = z.enum([
  "auto",
  "supporter",
  "donor",
  "hidden",
]);
export type BadgeDisplayPreference = z.infer<
  typeof BadgeDisplayPreferenceSchema
>;

export const VisualSettingsSchema = z.object({
  theme: ThemeIdSchema,
  customTheme: CustomThemePaletteSchema.optional(),
  fontFamily: FontFamilySchema,
  fontSize: FontSizeSchema,
  caretStyle: CaretStyleSchema,
  smoothCaret: z.boolean(),
  showRivalCursors: z.boolean().optional(),
  showLiveWpm: z.boolean(),
  showLiveAccuracy: z.boolean(),
  soundEnabled: z.boolean(),
  soundPack: SoundPackSchema.optional(),
  quackUnlocked: z.boolean().optional(),
  badgePreference: BadgeDisplayPreferenceSchema.optional(),
  duck: DuckCosmeticsSchema.optional(),
});
export type VisualSettings = z.infer<typeof VisualSettingsSchema>;

export const DEFAULT_VISUAL_SETTINGS: VisualSettings = {
  theme: "obsidian",
  fontFamily: "jetbrains-mono",
  fontSize: "md",
  caretStyle: "bar",
  smoothCaret: true,
  showLiveWpm: true,
  showLiveAccuracy: true,
  soundEnabled: false,
};

export const LayoutPresetIdSchema = z.enum(["minimal", "arena", "custom"]);
export type LayoutPresetId = z.infer<typeof LayoutPresetIdSchema>;

export const LayoutConfigSchema = z.object({
  presetId: LayoutPresetIdSchema,
  raceTrackPosition: z.enum(["top", "right", "inline-only", "hidden"]),
  typingBoxWidth: z.enum(["narrow", "standard", "wide"]),
  sparklinePosition: z.enum(["bottom", "sidebar", "hidden"]),
  rivalDisplay: z.enum(["bars", "inline-cursors", "both"]),
  hudDensity: z.enum(["compact", "standard", "detailed"]),
});
export type LayoutConfig = z.infer<typeof LayoutConfigSchema>;

export const BUILT_IN_LAYOUT_PRESETS: Record<"minimal" | "arena", LayoutConfig> =
  {
    minimal: {
      presetId: "minimal",
      raceTrackPosition: "hidden",
      typingBoxWidth: "standard",
      sparklinePosition: "bottom",
      rivalDisplay: "inline-cursors",
      hudDensity: "compact",
    },
    arena: {
      presetId: "arena",
      raceTrackPosition: "top",
      typingBoxWidth: "wide",
      sparklinePosition: "sidebar",
      rivalDisplay: "both",
      hudDensity: "detailed",
    },
  };

export const DEFAULT_LAYOUT_CONFIG: LayoutConfig =
  BUILT_IN_LAYOUT_PRESETS.minimal;

/**
 * Verifies that a layout configuration exactly matches one of the two
 * built-in free presets (`minimal` or `arena`), preventing free users from
 * smuggling custom field values under a built-in `presetId`.
 */
export function matchesBuiltInPreset(layout: LayoutConfig): boolean {
  if (layout.presetId !== "minimal" && layout.presetId !== "arena") {
    return false;
  }
  const builtIn = BUILT_IN_LAYOUT_PRESETS[layout.presetId];
  return (
    layout.presetId === builtIn.presetId &&
    layout.raceTrackPosition === builtIn.raceTrackPosition &&
    layout.typingBoxWidth === builtIn.typingBoxWidth &&
    layout.sparklinePosition === builtIn.sparklinePosition &&
    layout.rivalDisplay === builtIn.rivalDisplay &&
    layout.hudDensity === builtIn.hudDensity
  );
}

export const DisplayNameSchema = z
  .string()
  .trim()
  .min(2)
  .max(20)
  .regex(/^[a-zA-Z0-9 _-]+$/);

export const GuestIdentitySchema = z.object({
  guestId: z.uuid(),
  displayName: DisplayNameSchema,
});
export type GuestIdentity = z.infer<typeof GuestIdentitySchema>;

export const PlanSchema = z.enum(["free", "pro"]);
export type Plan = z.infer<typeof PlanSchema>;

export const UserRoleSchema = z.enum(["user", "admin"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

/**
 * Returns true when an account is entitled to Pro features (either via paid
 * Pro plan or staff/owner Admin role).
 */
export function hasProAccess(
  identity: { plan?: Plan | null; role?: UserRole | null } | null | undefined,
): boolean {
  return identity?.plan === "pro" || identity?.role === "admin";
}

export const SUPPORTER_PACK_PRICE_CENTS = 500;
export const MIN_TIP_CENTS = 100;
export const MAX_TIP_CENTS = 50_000;

export function isSupporterFinish(finish: DuckFinish | undefined): boolean {
  return (
    finish !== undefined &&
    (SUPPORTER_DUCK_FINISHES as readonly string[]).includes(finish)
  );
}

export function isSupporterAccessory(
  accessory: DuckAccessory | undefined,
): boolean {
  return (
    accessory !== undefined &&
    (SUPPORTER_DUCK_ACCESSORIES as readonly string[]).includes(accessory)
  );
}

export function isSupporterTrail(trail: DuckTrail | undefined): boolean {
  return (
    trail !== undefined &&
    (SUPPORTER_DUCK_TRAILS as readonly string[]).includes(trail)
  );
}

export function isSupporterFrame(frame: DuckFrame | undefined): boolean {
  return (
    frame !== undefined &&
    (SUPPORTER_DUCK_FRAMES as readonly string[]).includes(frame)
  );
}

export function isSupporterSoundPack(pack: SoundPack | undefined): boolean {
  return (
    pack !== undefined &&
    (SUPPORTER_SOUND_PACKS as readonly string[]).includes(pack)
  );
}

/**
 * Returns true if a VisualSettings update requests any Supporter-gated theme,
 * duck cosmetic, or sound pack without Pro/Admin entitlement.
 * Note: `quackUnlocked` and `soundPack: "quack"` are free Easter eggs and
 * never trigger a Pro check.
 */
export function hasUnauthorizedSupporterVisuals(
  visual: VisualSettings | undefined,
  isPro: boolean,
): boolean {
  if (!visual || isPro) {
    return false;
  }
  if (visual.theme === "custom") {
    return true;
  }
  if (isSupporterSoundPack(visual.soundPack)) {
    return true;
  }
  if (visual.duck) {
    if (
      isSupporterFinish(visual.duck.finish) ||
      isSupporterAccessory(visual.duck.accessory) ||
      isSupporterTrail(visual.duck.trail) ||
      isSupporterFrame(visual.duck.frame)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Strips any Supporter-only or earned-only (`cyber-duck`) cosmetics that the
 * user is not entitled to wear, falling back cleanly to free defaults.
 */
export function sanitizeDuckForEntitlement(
  duck: DuckCosmetics,
  opts: { isPro: boolean; cyberDuckUnlocked: boolean },
): DuckCosmetics {
  let finish = duck.finish;
  if (finish === "cyber-duck" && !opts.cyberDuckUnlocked) {
    finish = "mallard-teal";
  } else if (isSupporterFinish(finish) && !opts.isPro) {
    finish = "mallard-teal";
  }

  const accessory =
    isSupporterAccessory(duck.accessory) && !opts.isPro
      ? "shades"
      : duck.accessory;

  const trail =
    isSupporterTrail(duck.trail) && !opts.isPro ? "minimal-line" : duck.trail;

  const frame =
    isSupporterFrame(duck.frame) && !opts.isPro ? "default" : duck.frame;

  return {
    finish,
    accessory,
    trail,
    ...(frame && frame !== "default" ? { frame } : {}),
  };
}

/**
 * Sanitizes persisted or hydrated VisualSettings against current server-side
 * Pro, Cyber Duck, and Quack unlock entitlements.
 */
export function sanitizeVisualSettingsForEntitlement(
  visual: VisualSettings,
  opts: { isPro: boolean; cyberDuckUnlocked: boolean },
): VisualSettings {
  const nextTheme: ThemeId =
    visual.theme === "custom" && !opts.isPro ? "obsidian" : visual.theme;

  let nextSoundPack = visual.soundPack;
  if (isSupporterSoundPack(nextSoundPack) && !opts.isPro) {
    nextSoundPack = "classic";
  } else if (nextSoundPack === "quack" && !visual.quackUnlocked) {
    nextSoundPack = "classic";
  }

  const nextDuck = visual.duck
    ? sanitizeDuckForEntitlement(visual.duck, opts)
    : undefined;

  return {
    ...visual,
    theme: nextTheme,
    ...(nextSoundPack !== undefined ? { soundPack: nextSoundPack } : {}),
    ...(nextDuck ? { duck: nextDuck } : {}),
  };
}

/**
 * Resolves the public badge (`"supporter" | "donor" | null`) to display for an
 * account, respecting the user's `badgePreference` while preventing spoofing.
 */
export function resolveDisplayedBadge(input: {
  plan?: Plan | null;
  role?: UserRole | null;
  isDonor?: boolean | null;
  preference?: BadgeDisplayPreference | null;
}): PlayerBadge | null {
  const pref = input.preference ?? "auto";
  if (pref === "hidden") {
    return null;
  }

  const canWearSupporter = hasProAccess(input);
  const canWearDonor = Boolean(input.isDonor);

  if (pref === "donor") {
    if (canWearDonor) return "donor";
    return input.plan === "pro" ? "supporter" : null;
  }

  if (pref === "supporter") {
    if (canWearSupporter) return "supporter";
    return canWearDonor ? "donor" : null;
  }

  // "auto": prefer earned/paid Supporter over Donor (don't auto-tag non-pro Admins unless they tipped or opted in)
  if (input.plan === "pro") {
    return "supporter";
  }
  if (canWearDonor) {
    return "donor";
  }
  return null;
}
