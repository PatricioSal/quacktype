import { z } from "zod";

export const ThemeIdSchema = z.enum([
  "obsidian",
  "paper",
  "nord",
  "terminal",
  "warm-sand",
]);
export type ThemeId = z.infer<typeof ThemeIdSchema>;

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

export const THEMES: Record<ThemeId, ThemePalette> = {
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

export const DuckFinishSchema = z.enum([
  "mallard-teal",
  "classic-gold",
  "midnight-onyx",
  "coral",
  "sakura-pink",
  "cyber-duck",
]);
export type DuckFinish = z.infer<typeof DuckFinishSchema>;

export const DuckAccessorySchema = z.enum([
  "none",
  "shades",
  "crown",
  "headphones",
  "beanie",
  "wizard-hat",
]);
export type DuckAccessory = z.infer<typeof DuckAccessorySchema>;

export const DuckTrailSchema = z.enum([
  "minimal-line",
  "subtle-ripple",
  "sparks",
]);
export type DuckTrail = z.infer<typeof DuckTrailSchema>;

export const DuckCosmeticsSchema = z.object({
  finish: DuckFinishSchema,
  accessory: DuckAccessorySchema,
  trail: DuckTrailSchema,
});
export type DuckCosmetics = z.infer<typeof DuckCosmeticsSchema>;

export const DEFAULT_DUCK_COSMETICS: DuckCosmetics = {
  finish: "mallard-teal",
  accessory: "shades",
  trail: "minimal-line",
};

export const CYBER_DUCK_UNLOCK_WPM_TENTHS = 1500;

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

export const VisualSettingsSchema = z.object({
  theme: ThemeIdSchema,
  fontFamily: FontFamilySchema,
  fontSize: FontSizeSchema,
  caretStyle: CaretStyleSchema,
  smoothCaret: z.boolean(),
  showLiveWpm: z.boolean(),
  showLiveAccuracy: z.boolean(),
  soundEnabled: z.boolean(),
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
