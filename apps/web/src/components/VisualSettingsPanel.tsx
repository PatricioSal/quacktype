"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  DEFAULT_CUSTOM_THEME,
  DisplayNameSchema,
  QUACK_UNLOCK_CLICKS,
  THEMES,
  computeContrastRatio,
  getThemeDisplayName,
  resolveDuckCosmetics,
  type BadgeDisplayPreference,
  type BuiltInThemeId,
  type CaretStyle,
  type CustomThemePalette,
  type DuckAccessory,
  type DuckFinish,
  type DuckFrame,
  type DuckTrail,
  type FontFamily,
  type FontSize,
  type SoundPack,
} from "@typing-game/shared";
import {
  DUCK_ACCESSORY_OPTIONS,
  DUCK_FINISH_OPTIONS,
  DUCK_FRAME_OPTIONS,
  DUCK_TRAIL_OPTIONS,
  DuckAvatar,
} from "./DuckAvatar";
import { useAuthSession } from "../lib/auth-client";
import { usePreferences } from "./PreferencesProvider";
import { DuckTrailEffect, TrailGlyph, getTrailBarBackground } from "./RaceTrack";
import {
  SOUND_PACK_OPTIONS,
  playFinishChime,
  playKeyClick,
} from "../lib/sound";

const THEME_OPTIONS: readonly {
  id: BuiltInThemeId;
  label: string;
  subtitle: string;
}[] = [
  { id: "obsidian", label: "Obsidian Dark", subtitle: "Low-glare charcoal" },
  { id: "paper", label: "Paper Light", subtitle: "Crisp daylight ink" },
  { id: "nord", label: "Nord", subtitle: "Arctic slate frost" },
  { id: "terminal", label: "Terminal Green", subtitle: "Phosphor console" },
  { id: "warm-sand", label: "Warm Sand", subtitle: "Soft parchment" },
];

const FONT_OPTIONS: readonly {
  id: FontFamily;
  label: string;
  sample: string;
  fontCss: string;
}[] = [
  {
    id: "jetbrains-mono",
    label: "JetBrains Mono",
    sample: "Aa 01",
    fontCss:
      "var(--font-jetbrains-mono), ui-monospace, SFMono-Regular, Menlo, monospace",
  },
  {
    id: "fira-code",
    label: "Fira Code",
    sample: "Aa 01",
    fontCss:
      "var(--font-fira-code), ui-monospace, SFMono-Regular, Menlo, monospace",
  },
  {
    id: "inter",
    label: "Inter",
    sample: "Aa 01",
    fontCss:
      "var(--font-inter), ui-sans-serif, system-ui, -apple-system, sans-serif",
  },
];

const SIZE_OPTIONS: readonly { id: FontSize; label: string; tag: string }[] = [
  { id: "sm", label: "Small", tag: "SM" },
  { id: "md", label: "Medium", tag: "MD" },
  { id: "lg", label: "Large", tag: "LG" },
];

const CARET_OPTIONS: readonly { id: CaretStyle; label: string }[] = [
  { id: "bar", label: "Bar" },
  { id: "block", label: "Block" },
  { id: "underline", label: "Underline" },
];

const BADGE_PREFERENCE_OPTIONS: readonly {
  id: BadgeDisplayPreference;
  label: string;
}[] = [
  { id: "auto", label: "Auto" },
  { id: "supporter", label: "Supporter" },
  { id: "donor", label: "Donor" },
  { id: "hidden", label: "Hidden" },
];

const CUSTOM_THEME_CORE_FIELDS: readonly {
  key: "bg" | "surface" | "text" | "accent" | "caret" | "error";
  label: string;
}[] = [
  { key: "bg", label: "Background" },
  { key: "surface", label: "Surface" },
  { key: "text", label: "Text" },
  { key: "accent", label: "Accent" },
  { key: "caret", label: "Caret" },
  { key: "error", label: "Error" },
];

const CUSTOM_THEME_ADVANCED_FIELDS: readonly {
  key: "surfaceAlt" | "border" | "muted" | "accentSecondary";
  label: string;
}[] = [
  { key: "surfaceAlt", label: "Surface Alt" },
  { key: "border", label: "Border" },
  { key: "muted", label: "Muted Text" },
  { key: "accentSecondary", label: "Secondary Accent" },
];

function formatNameValidationError(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length < 2 || trimmed.length > 20) {
    return "Display name must be between 2 and 20 characters.";
  }
  return "Use only letters, numbers, spaces, hyphens, or underscores.";
}

interface ToggleRowProps {
  label: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
  disabled?: boolean;
  extraAction?: React.ReactNode;
}

function ToggleRow({
  label,
  description,
  checked,
  onToggle,
  disabled = false,
  extraAction,
}: ToggleRowProps) {
  const labelId = useId();
  const descId = useId();

  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/50 px-4 py-3">
      <div className="min-w-0">
        <div id={labelId} className="text-sm font-medium text-[var(--text)]">
          {label}
        </div>
        <p id={descId} className="mt-0.5 text-xs text-[var(--muted)]">
          {description}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2.5">
        {extraAction}
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-labelledby={labelId}
          aria-describedby={descId}
          disabled={disabled}
          onClick={onToggle}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
            checked
              ? "border-[var(--accent)] bg-[var(--accent)]"
              : "border-[var(--border)] bg-[var(--bg)]"
          }`}
        >
          <span
            aria-hidden="true"
            className={`inline-block h-4 w-4 rounded-full transition-transform ${
              checked
                ? "translate-x-5 bg-[var(--bg)]"
                : "translate-x-1 bg-[var(--muted)]"
            }`}
          />
        </button>
      </div>
    </div>
  );
}

/**
 * QuackType visual preferences and theme-independent duck customizer.
 * Left column controls Page Appearance (theme, typography, caret);
 * Right column controls My Duck (finish, accessory, race trail) with a split dark/light proof stage.
 */
export function VisualSettingsPanel() {
  const { user } = useAuthSession();
  const {
    guest,
    updateGuestName,
    visual,
    updateVisual,
    cyberDuckUnlocked,
    canCustomizeLayout,
    isDonor,
    quackUnlocked,
    unlockQuack,
    profilePublic,
    updateProfilePublic,
  } = usePreferences();

  const [draftName, setDraftName] = useState<string>(guest.displayName);
  const [nameError, setNameError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [showAdvancedTheme, setShowAdvancedTheme] = useState<boolean>(false);
  const [quackUnlockNotice, setQuackUnlockNotice] = useState<string | null>(
    null,
  );
  const testSoundClicksRef = useRef<number>(0);
  const [isUpdatingPrivacy, setIsUpdatingPrivacy] = useState<boolean>(false);
  const [privacyNotice, setPrivacyNotice] = useState<string | null>(null);
  const [privacyError, setPrivacyError] = useState<string | null>(null);

  const duck = resolveDuckCosmetics(visual.duck);
  const activeSoundPack: SoundPack = visual.soundPack ?? "classic";
  const customTheme: CustomThemePalette =
    visual.customTheme ?? DEFAULT_CUSTOM_THEME;
  const contrastRatio = computeContrastRatio(customTheme.bg, customTheme.text);

  useEffect(() => {
    setDraftName(guest.displayName);
  }, [guest.displayName]);

  const handleNameSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = DisplayNameSchema.safeParse(draftName);
    if (!parsed.success) {
      setSavedNotice(null);
      setNameError(formatNameValidationError(draftName));
      return;
    }

    const updated = updateGuestName(parsed.data);
    setDraftName(updated.displayName);
    setNameError(null);
    setSavedNotice(`Saved as ${updated.displayName}`);
  };

  const handleToggleSound = () => {
    const nextEnabled = !visual.soundEnabled;
    updateVisual({ soundEnabled: nextEnabled });
    if (nextEnabled) {
      playKeyClick("normal", activeSoundPack);
    }
  };

  const handleTestSoundClick = () => {
    if (!quackUnlocked) {
      testSoundClicksRef.current += 1;
      if (testSoundClicksRef.current >= QUACK_UNLOCK_CLICKS) {
        unlockQuack();
        playFinishChime("quack");
        setQuackUnlockNotice("Secret unlocked: Quack keystroke sound!");
        return;
      }
    }
    playKeyClick("normal", activeSoundPack);
  };

  const handleToggleProfilePrivacy = async () => {
    if (!user || isUpdatingPrivacy) {
      return;
    }
    const next = !profilePublic;
    setIsUpdatingPrivacy(true);
    setPrivacyNotice(null);
    setPrivacyError(null);
    const result = await updateProfilePublic(next);
    setIsUpdatingPrivacy(false);
    if (!result.ok) {
      setPrivacyError(
        result.error ?? "Unable to update profile visibility right now.",
      );
      return;
    }
    setPrivacyNotice(
      next
        ? "Your public profile and match history are visible."
        : "Your profile and match history are now private.",
    );
  };

  const handleSelectCustomTheme = () => {
    if (!canCustomizeLayout) {
      return;
    }
    updateVisual({
      theme: "custom",
      customTheme: visual.customTheme ?? DEFAULT_CUSTOM_THEME,
    });
  };

  const handleUpdateCustomColor = (
    key: keyof CustomThemePalette,
    value: string,
  ) => {
    if (!canCustomizeLayout) {
      return;
    }
    updateVisual({
      theme: "custom",
      customTheme: {
        ...customTheme,
        [key]: value,
      },
    });
  };

  const handleSeedCustomFromPreset = (presetId: BuiltInThemeId) => {
    if (!canCustomizeLayout) {
      return;
    }
    const base = THEMES[presetId];
    updateVisual({
      theme: "custom",
      customTheme: {
        bg: base.bg,
        surface: base.surface,
        text: base.text,
        accent: base.accent,
        error: base.error,
        caret: base.caret,
      },
    });
  };

  const updateDuckFinish = (finish: DuckFinish) => {
    if (finish === "cyber-duck" && !cyberDuckUnlocked) {
      return;
    }
    const option = DUCK_FINISH_OPTIONS.find((item) => item.id === finish);
    if (option?.supporterOnly && !canCustomizeLayout) {
      return;
    }
    updateVisual({ duck: { ...duck, finish } });
  };

  const updateDuckAccessory = (accessory: DuckAccessory) => {
    const option = DUCK_ACCESSORY_OPTIONS.find((item) => item.id === accessory);
    if (option?.supporterOnly && !canCustomizeLayout) {
      return;
    }
    updateVisual({ duck: { ...duck, accessory } });
  };

  const updateDuckTrail = (trail: DuckTrail) => {
    const option = DUCK_TRAIL_OPTIONS.find((item) => item.id === trail);
    if (option?.supporterOnly && !canCustomizeLayout) {
      return;
    }
    updateVisual({ duck: { ...duck, trail } });
  };

  const updateDuckFrame = (frame: DuckFrame) => {
    const option = DUCK_FRAME_OPTIONS.find((item) => item.id === frame);
    if (option?.supporterOnly && !canCustomizeLayout) {
      return;
    }
    updateVisual({
      duck: {
        ...duck,
        ...(frame === "default" ? { frame: undefined } : { frame }),
      },
    });
  };

  const updateSoundPack = (pack: SoundPack) => {
    const option = SOUND_PACK_OPTIONS.find((item) => item.id === pack);
    if (option?.supporterOnly && !canCustomizeLayout) {
      return;
    }
    if (pack === "quack" && !quackUnlocked) {
      return;
    }
    updateVisual({ soundPack: pack });
    playKeyClick("normal", pack);
  };

  return (
    <section
      aria-labelledby="visual-settings-heading"
      className="space-y-6"
    >
      {/* Two-Column Hero: Page Appearance vs. My Duck (Theme-Independent) */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        {/* Left Column: Page Appearance */}
        <div className="flex flex-col gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] pb-4">
              <div className="min-w-0">
                <h2
                  id="visual-settings-heading"
                  className="text-base font-semibold tracking-tight text-[var(--text)]"
                >
                  Page Appearance
                </h2>
                <p className="mt-0.5 text-xs text-[var(--muted)]">
                  Changes colors &amp; typography only — never changes your duck
                </p>
              </div>
              <span className="shrink-0 whitespace-nowrap font-mono text-[11px] font-medium text-[var(--muted)]">
                5 free · Custom Pro
              </span>
            </div>

            {/* Page Themes */}
            <div className="space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-xs font-medium text-[var(--muted)]">
                  Page theme
                </h3>
                <span className="text-xs text-[var(--muted)]">
                  {getThemeDisplayName(visual.theme)}
                </span>
              </div>

              <div
                role="group"
                aria-label="Theme"
                className="grid grid-cols-2 gap-2.5 sm:grid-cols-3"
              >
                {THEME_OPTIONS.map((option) => {
                  const palette = THEMES[option.id];
                  const isSelected = visual.theme === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      data-theme-option={option.id}
                      aria-pressed={isSelected}
                      onClick={() => updateVisual({ theme: option.id })}
                      className={`flex flex-col items-start gap-2 rounded-lg border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        isSelected
                          ? "border-[var(--accent)] bg-[var(--surface-alt)]"
                          : "border-[var(--border)] bg-[var(--bg)]/60 hover:border-[var(--accent)]/50"
                      }`}
                    >
                      <div
                        className="relative flex w-full flex-col gap-1.5 rounded-md border p-2"
                        style={{
                          backgroundColor: palette.bg,
                          borderColor: palette.border,
                        }}
                        aria-hidden="true"
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            data-swatch="surface"
                            className="h-2.5 w-6 rounded-sm border"
                            style={{
                              backgroundColor: palette.surface,
                              borderColor: palette.border,
                            }}
                          />
                          <span
                            data-swatch="text"
                            className="h-2 w-8 rounded-sm opacity-75"
                            style={{ backgroundColor: palette.text }}
                          />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span
                            data-swatch="accent"
                            className="h-2 w-7 rounded-full"
                            style={{ backgroundColor: palette.accent }}
                          />
                          <span
                            data-swatch="error"
                            className="h-2 w-3 rounded-full"
                            style={{ backgroundColor: palette.accentSecondary }}
                          />
                        </div>
                      </div>

                      <div className="flex w-full items-center justify-between gap-1">
                        <span className="truncate text-xs font-semibold text-[var(--text)]">
                          {option.label}
                        </span>
                        {isSelected ? (
                          <span
                            aria-hidden="true"
                            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[10px] font-bold text-[#0b0d11]"
                          >
                            ✓
                          </span>
                        ) : null}
                      </div>
                    </button>
                  );
                })}

                {/* Custom Supporter Theme Option */}
                <button
                  type="button"
                  disabled={!canCustomizeLayout}
                  data-theme-option="custom"
                  aria-pressed={visual.theme === "custom"}
                  onClick={handleSelectCustomTheme}
                  className={`flex flex-col items-start gap-2 rounded-lg border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                    !canCustomizeLayout
                      ? "cursor-not-allowed border-[var(--border)] bg-[var(--bg)]/40 opacity-70"
                      : visual.theme === "custom"
                        ? "border-[var(--accent)] bg-[var(--surface-alt)]"
                        : "border-[var(--border)] bg-[var(--bg)]/60 hover:border-[var(--accent)]/50"
                  }`}
                >
                  <div
                    className="relative flex w-full flex-col gap-1.5 rounded-md border p-2"
                    style={{
                      backgroundColor: customTheme.bg,
                      borderColor: "var(--border)",
                    }}
                    aria-hidden="true"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-6 rounded-sm border border-white/15"
                        style={{ backgroundColor: customTheme.surface }}
                      />
                      <span
                        className="h-2 w-8 rounded-sm opacity-75"
                        style={{ backgroundColor: customTheme.text }}
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2 w-7 rounded-full"
                        style={{ backgroundColor: customTheme.accent }}
                      />
                      <span
                        className="h-2 w-3 rounded-full"
                        style={{ backgroundColor: customTheme.error }}
                      />
                    </div>
                  </div>
                  <div className="flex w-full items-center justify-between gap-1">
                    <span className="truncate text-xs font-semibold text-[var(--text)]">
                      Custom
                    </span>
                    {!canCustomizeLayout ? (
                      <span className="rounded border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-amber-300">
                        Supporter
                      </span>
                    ) : visual.theme === "custom" ? (
                      <span
                        aria-hidden="true"
                        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[10px] font-bold text-[#0b0d11]"
                      >
                        ✓
                      </span>
                    ) : null}
                  </div>
                </button>
              </div>

              {!canCustomizeLayout ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/30 bg-amber-400/5 px-3 py-2 text-xs">
                  <span className="text-[var(--muted)]">
                    Want to design your own page color palette?
                  </span>
                  <Link
                    href="/support"
                    className="font-semibold text-amber-300 underline-offset-2 hover:underline"
                  >
                    Unlock Custom Themes ($5) →
                  </Link>
                </div>
              ) : null}

              {canCustomizeLayout && visual.theme === "custom" ? (
                <div
                  data-testid="custom-theme-builder"
                  className="space-y-3 rounded-xl border border-[var(--accent)]/40 bg-[var(--surface-alt)]/40 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text)]">
                      Custom Theme Builder
                    </span>
                    <div className="flex items-center gap-2">
                      <span
                        data-testid="custom-theme-contrast"
                        className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                          contrastRatio >= 4.5
                            ? "border-[var(--accent)]/40 bg-[var(--accent)]/10 text-[var(--accent)]"
                            : "border-[var(--error)]/40 bg-[var(--error)]/10 text-[var(--error)]"
                        }`}
                      >
                        Contrast {contrastRatio.toFixed(1)}:1
                        {contrastRatio < 4.5 ? " (Low)" : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSeedCustomFromPreset("obsidian")}
                        className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)] hover:text-[var(--text)]"
                      >
                        Reset
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {CUSTOM_THEME_CORE_FIELDS.map((field) => (
                      <label
                        key={field.key}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]/60 px-2.5 py-1.5 text-xs"
                      >
                        <span className="text-[var(--text)]">{field.label}</span>
                        <input
                          type="color"
                          aria-label={`Custom ${field.label}`}
                          value={customTheme[field.key]}
                          onChange={(event) =>
                            handleUpdateCustomColor(
                              field.key,
                              event.target.value,
                            )
                          }
                          className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                        />
                      </label>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-[var(--muted)]">
                        Start from:
                      </span>
                      {THEME_OPTIONS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleSeedCustomFromPreset(preset.id)}
                          className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--muted)] hover:border-[var(--accent)]/50 hover:text-[var(--text)]"
                        >
                          {preset.label.split(" ")[0]}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAdvancedTheme((prev) => !prev)}
                      className="text-[11px] font-medium text-[var(--accent)] hover:underline"
                    >
                      {showAdvancedTheme ? "Hide advanced" : "Advanced tokens"}
                    </button>
                  </div>

                  {showAdvancedTheme ? (
                    <div className="grid grid-cols-2 gap-2.5 border-t border-[var(--border)] pt-3">
                      {CUSTOM_THEME_ADVANCED_FIELDS.map((field) => (
                        <label
                          key={field.key}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]/60 px-2.5 py-1.5 text-xs"
                        >
                          <span className="text-[var(--muted)]">
                            {field.label}
                          </span>
                          <input
                            type="color"
                            aria-label={`Custom ${field.label}`}
                            value={
                              customTheme[field.key] ??
                              (field.key === "surfaceAlt"
                                ? THEMES.obsidian.surfaceAlt
                                : field.key === "border"
                                  ? THEMES.obsidian.border
                                  : field.key === "muted"
                                    ? THEMES.obsidian.muted
                                    : THEMES.obsidian.accentSecondary)
                            }
                            onChange={(event) =>
                              handleUpdateCustomColor(
                                field.key,
                                event.target.value,
                              )
                            }
                            className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                          />
                        </label>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* Typography & Caret */}
            <div className="space-y-4 border-t border-[var(--border)] pt-4">
              <h3 className="text-xs font-medium text-[var(--muted)]">
                Typography &amp; caret
              </h3>

              <div className="space-y-2">
                <span className="text-xs font-medium text-[var(--text)]">
                  Font
                </span>
                <div
                  role="group"
                  aria-label="Font family"
                  className="grid grid-cols-1 gap-2 sm:grid-cols-3"
                >
                  {FONT_OPTIONS.map((font) => {
                    const isSelected = visual.fontFamily === font.id;
                    return (
                      <button
                        key={font.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => updateVisual({ fontFamily: font.id })}
                        className={`flex flex-col items-start gap-1 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                          isSelected
                            ? "border-[var(--accent)] bg-[var(--surface-alt)] text-[var(--accent)]"
                            : "border-[var(--border)] bg-[var(--bg)]/60 text-[var(--text)] hover:border-[var(--accent)]/50"
                        }`}
                      >
                        <span className="leading-tight">{font.label}</span>
                        <span
                          className="text-[11px] text-[var(--muted)]"
                          style={{ fontFamily: font.fontCss }}
                        >
                          {font.sample}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <span className="text-xs font-medium text-[var(--text)]">
                    Font Size
                  </span>
                  <div
                    role="group"
                    aria-label="Font size"
                    className="grid grid-cols-3 gap-2"
                  >
                    {SIZE_OPTIONS.map((size) => {
                      const isSelected = visual.fontSize === size.id;
                      return (
                        <button
                          key={size.id}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => updateVisual({ fontSize: size.id })}
                          className={`whitespace-nowrap rounded-lg border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                            isSelected
                              ? "border-[var(--accent)] bg-[var(--surface-alt)] text-[var(--accent)]"
                              : "border-[var(--border)] bg-[var(--bg)]/60 text-[var(--text)] hover:border-[var(--accent)]/50"
                          }`}
                        >
                          {size.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-medium text-[var(--text)]">
                    Caret
                  </span>
                  <div
                    role="group"
                    aria-label="Caret style"
                    className="grid grid-cols-3 gap-2"
                  >
                    {CARET_OPTIONS.map((caret) => {
                      const isSelected = visual.caretStyle === caret.id;
                      return (
                        <button
                          key={caret.id}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => updateVisual({ caretStyle: caret.id })}
                          className={`flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                            isSelected
                              ? "border-[var(--accent)] bg-[var(--surface-alt)] text-[var(--accent)]"
                              : "border-[var(--border)] bg-[var(--bg)]/60 text-[var(--text)] hover:border-[var(--accent)]/50"
                          }`}
                        >
                          <span aria-hidden="true" className="font-mono">
                            {caret.id === "bar"
                              ? "|"
                              : caret.id === "block"
                                ? "▮"
                                : "_"}
                          </span>
                          <span>{caret.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Live Typing Text Box Preview */}
            <div className="border-t border-[var(--border)] pt-4">
              <div
                data-testid="visual-text-preview"
                data-preview-theme={visual.theme}
                data-preview-font={visual.fontFamily}
                data-preview-size={visual.fontSize}
                data-preview-caret={visual.caretStyle}
                data-preview-smooth-caret={String(visual.smoothCaret)}
                className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)]/70 pb-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-medium text-[var(--muted)]">
                      Live Text Preview
                    </span>
                    {visual.showLiveWpm ? (
                      <span
                        data-testid="preview-live-wpm"
                        className="font-mono font-semibold tabular-nums text-[var(--accent)]"
                      >
                        94 WPM
                      </span>
                    ) : null}
                    {visual.showLiveAccuracy ? (
                      <span
                        data-testid="preview-live-accuracy"
                        className="font-mono font-semibold tabular-nums text-[var(--accent-secondary)]"
                      >
                        97.4%
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted)]">
                    <span>{getThemeDisplayName(visual.theme)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="uppercase">{visual.fontSize}</span>
                    <span aria-hidden="true">·</span>
                    <span>{visual.caretStyle} caret</span>
                  </div>
                </div>

                <p
                  aria-label="Sample typing prompt preview"
                  className="mt-3.5 select-none break-words"
                  style={{
                    fontFamily: "var(--font-typing)",
                    fontSize: "var(--typing-font-size)",
                    lineHeight: "var(--typing-line-height)",
                  }}
                >
                  <span className="text-[var(--text)]">The quick brown </span>
                  <span className="text-[var(--text)]">f</span>
                  <span className="text-[var(--error)] underline decoration-[var(--error)]/70 underline-offset-4">
                    p
                  </span>
                  <span className="text-[var(--text)]">x </span>
                  <span className="text-[var(--text)]">ju</span>
                  <span
                    data-testid="preview-caret"
                    data-caret-style={visual.caretStyle}
                    className={`relative inline-block ${
                      visual.smoothCaret
                        ? "transition-all duration-100 ease-out"
                        : ""
                    } ${
                      visual.caretStyle === "block"
                        ? "rounded-[2px] bg-[var(--caret)] text-[var(--bg)]"
                        : visual.caretStyle === "underline"
                          ? "border-b-2 border-[var(--caret)] text-[var(--muted)]"
                          : "text-[var(--muted)]"
                    }`}
                  >
                    {visual.caretStyle === "bar" ? (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -left-[1px] top-[0.12em] bottom-[0.12em] w-[2px] rounded-full bg-[var(--caret)]"
                      />
                    ) : null}
                    m
                  </span>
                  <span className="text-[var(--muted)]/80">
                    ps over the lazy keyboard at 98 wpm.
                  </span>
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: My Duck (Theme-Independent) */}
        <div
          data-testid="duck-customizer-panel"
          className="flex flex-col gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--border)] pb-3.5">
              <h2 className="text-base font-semibold tracking-tight text-[var(--text)]">
                My Duck (Theme-Independent)
              </h2>
              <span className="text-xs text-[var(--muted)]">
                Synced across lobbies
              </span>
            </div>

            {/* Split Obsidian Dark / Paper Light Stage (Mockup 10) */}
            <div
              data-testid="duck-split-preview"
              className="relative flex h-48 w-full items-center justify-center overflow-hidden rounded-xl border border-[var(--border)]"
            >
              <div
                data-testid="duck-split-backdrop"
                className="absolute inset-0 grid h-full w-full grid-cols-2"
                aria-hidden="true"
              >
                <div className="bg-[#0b0d11]" />
                <div className="bg-[#f8f7f4]" />
              </div>
              <span className="absolute right-2.5 top-2.5 z-20 rounded-full border border-[#dcd8cf] bg-[#ffffff]/95 px-2.5 py-1 text-[11px] font-medium text-[#18181b] shadow-sm">
                Always stays your look on every theme
              </span>
              <div className="relative z-10 mt-4 drop-shadow-md">
                <DuckAvatar
                  duck={duck}
                  size={88}
                  framed
                  label={`Duck preview: ${duck.finish} with ${duck.accessory}`}
                />
              </div>
            </div>

            {/* Live Mini Race Track Preview */}
            <div
              data-testid="duck-trail-preview"
              data-duck-trail={duck.trail}
              className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 px-3.5 py-2.5"
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-[var(--muted)]">
                  Race Track Preview
                </span>
                <span className="font-mono text-[var(--accent)]">
                  {DUCK_TRAIL_OPTIONS.find((t) => t.id === duck.trail)?.label ??
                    "Minimal Line"}
                </span>
              </div>
              <div className="relative flex items-center pt-2 pb-1">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]/80">
                  <div
                    className="h-full w-[68%] rounded-full transition-all duration-200"
                    style={{
                      background: getTrailBarBackground(
                        duck.trail,
                        "var(--accent)",
                      ),
                    }}
                  />
                </div>
                <DuckTrailEffect
                  trail={duck.trail}
                  progressPercent={68}
                  testId="duck-trail-preview-effect"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-1.5 -translate-x-1/2"
                  style={{ left: "68%" }}
                >
                  <DuckAvatar
                    duck={duck}
                    size={24}
                    testId="duck-trail-preview-avatar"
                  />
                </div>
              </div>
            </div>

            {/* Duck Finish / Color */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-medium text-[var(--muted)]">
                Duck finish
              </h3>
              <div
                role="group"
                aria-label="Duck finish"
                className="grid grid-cols-2 gap-2.5 sm:grid-cols-3"
              >
                {DUCK_FINISH_OPTIONS.map((option) => {
                  const isCyberLocked =
                    option.id === "cyber-duck" && !cyberDuckUnlocked;
                  const isSupporterLocked =
                    Boolean(option.supporterOnly) && !canCustomizeLayout;
                  const isLocked = isCyberLocked || isSupporterLocked;
                  const isSelected = !isLocked && duck.finish === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      disabled={isLocked}
                      data-duck-finish-option={option.id}
                      aria-pressed={isSelected}
                      onClick={() => updateDuckFinish(option.id)}
                      className={`relative flex flex-col items-center gap-1.5 rounded-lg border px-2.5 py-2.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        isLocked
                          ? "cursor-not-allowed border-[var(--border)] bg-[var(--bg)]/40 text-[var(--muted)] opacity-65"
                          : isSelected
                            ? "border-[var(--accent)] bg-[var(--surface-alt)] text-[var(--text)]"
                            : "border-[var(--border)] bg-[var(--bg)]/50 text-[var(--muted)] hover:border-[var(--accent)]/50 hover:text-[var(--text)]"
                      }`}
                    >
                      {isLocked ? (
                        <span
                          aria-label="Locked"
                          className="absolute right-2 top-2 text-[var(--muted)]"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.75"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          >
                            <rect
                              x="4"
                              y="11"
                              width="16"
                              height="10"
                              rx="2"
                            />
                            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                          </svg>
                        </span>
                      ) : null}
                      <span
                        aria-hidden="true"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full border-2"
                        style={{
                          backgroundColor: option.swatch,
                          borderColor: isSelected ? "#facc15" : "#262f3f",
                          opacity: isLocked ? 0.5 : 1,
                        }}
                      >
                        {isSelected ? (
                          <span className="text-[11px] font-bold text-[#0b0d11]">
                            ✓
                          </span>
                        ) : null}
                      </span>
                      <span className="text-xs font-medium leading-tight">
                        {option.label}
                      </span>
                      {isCyberLocked ? (
                        <span className="text-[10px] leading-none text-[var(--muted)]">
                          150 WPM · Locked
                        </span>
                      ) : isSupporterLocked ? (
                        <span className="text-[10px] leading-none text-amber-300">
                          Supporter
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Accessory */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-medium text-[var(--muted)]">
                Accessory
              </h3>
              <div
                role="group"
                aria-label="Duck accessory"
                className="grid grid-cols-2 gap-2 sm:grid-cols-3"
              >
                {DUCK_ACCESSORY_OPTIONS.map((option) => {
                  const isLocked =
                    Boolean(option.supporterOnly) && !canCustomizeLayout;
                  const isSelected = !isLocked && duck.accessory === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      disabled={isLocked}
                      data-duck-accessory-option={option.id}
                      aria-pressed={isSelected}
                      onClick={() => updateDuckAccessory(option.id)}
                      className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        isLocked
                          ? "cursor-not-allowed border-[var(--border)] bg-[var(--bg)]/40 text-[var(--muted)] opacity-60"
                          : isSelected
                            ? "border-[var(--accent)] bg-[var(--surface-alt)] text-[var(--accent)]"
                            : "border-[var(--border)] bg-[var(--bg)]/50 text-[var(--muted)] hover:border-[var(--accent)]/50 hover:text-[var(--text)]"
                      }`}
                    >
                      <span className="whitespace-nowrap">{option.label}</span>
                      {isLocked ? (
                        <span className="text-[9px] uppercase text-amber-300">
                          Pro
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Race Trail */}
            <div className="space-y-2">
              <h3 className="text-xs font-medium text-[var(--muted)]">
                Race trail
              </h3>
              <div
                role="group"
                aria-label="Race trail"
                className="grid grid-cols-2 gap-2 sm:grid-cols-4"
              >
                {DUCK_TRAIL_OPTIONS.map((option) => {
                  const isLocked =
                    Boolean(option.supporterOnly) && !canCustomizeLayout;
                  const isSelected = !isLocked && duck.trail === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      disabled={isLocked}
                      data-duck-trail-option={option.id}
                      aria-pressed={isSelected}
                      onClick={() => updateDuckTrail(option.id)}
                      className={`flex flex-col items-center gap-1.5 rounded-lg border px-2 py-2 text-center text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        isLocked
                          ? "cursor-not-allowed border-[var(--border)] bg-[var(--bg)]/40 text-[var(--muted)] opacity-75"
                          : isSelected
                            ? "border-[var(--accent)] bg-[var(--surface-alt)] text-[var(--accent)]"
                            : "border-[var(--border)] bg-[var(--bg)]/50 text-[var(--muted)] hover:border-[var(--accent)]/50 hover:text-[var(--text)]"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="relative flex h-5 w-full items-center justify-center rounded border border-[var(--border)]/70 bg-[#0b0d11] px-2"
                      >
                        <span
                          className="h-1 w-full rounded-full"
                          style={{
                            background: getTrailBarBackground(
                              option.id,
                              "#64748b",
                            ),
                          }}
                        />
                        <TrailGlyph trail={option.id} className="ml-1" />
                      </span>
                      <span className="leading-tight">{option.label}</span>
                      {isLocked ? (
                        <span className="text-[9px] uppercase text-amber-300">
                          Supporter
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Portrait Frame */}
            <div className="space-y-2">
              <h3 className="text-xs font-medium text-[var(--muted)]">
                Portrait frame
              </h3>
              <div
                role="group"
                aria-label="Duck portrait frame"
                className="grid grid-cols-3 gap-2"
              >
                {DUCK_FRAME_OPTIONS.map((option) => {
                  const isLocked =
                    Boolean(option.supporterOnly) && !canCustomizeLayout;
                  const activeFrame = duck.frame ?? "default";
                  const isSelected = !isLocked && activeFrame === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      disabled={isLocked}
                      data-duck-frame-option={option.id}
                      aria-pressed={isSelected}
                      onClick={() => updateDuckFrame(option.id)}
                      className={`flex flex-col items-center gap-1.5 rounded-lg border px-2 py-2 text-center text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        isLocked
                          ? "cursor-not-allowed border-[var(--border)] bg-[var(--bg)]/40 text-[var(--muted)] opacity-75"
                          : isSelected
                            ? "border-[var(--accent)] bg-[var(--surface-alt)] text-[var(--accent)]"
                            : "border-[var(--border)] bg-[var(--bg)]/50 text-[var(--muted)] hover:border-[var(--accent)]/50 hover:text-[var(--text)]"
                      }`}
                    >
                      <DuckAvatar
                        duck={{ ...duck, frame: option.id }}
                        size={28}
                        framed
                        testId={`duck-frame-preview-${option.id}`}
                      />
                      <span className="leading-tight">{option.label}</span>
                      {isLocked ? (
                        <span className="text-[9px] uppercase text-amber-300">
                          Supporter
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Profile Name + HUD/Audio Toggles */}
      <div className="space-y-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        {/* Guest Nickname Editor */}
        <form onSubmit={handleNameSubmit} noValidate className="space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <label
              htmlFor="guest-display-name"
              className="text-sm font-medium text-[var(--text)]"
            >
              Guest Display Name
            </label>
            <span id="guest-name-hint" className="text-xs text-[var(--muted)]">
              2–20 chars · letters, numbers, spaces, _ or -
            </span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              id="guest-display-name"
              name="displayName"
              type="text"
              value={draftName}
              onChange={(event) => {
                setDraftName(event.target.value);
                if (nameError) {
                  setNameError(null);
                }
                if (savedNotice) {
                  setSavedNotice(null);
                }
              }}
              aria-invalid={nameError ? "true" : "false"}
              aria-describedby={nameError ? "guest-name-error" : "guest-name-hint"}
              placeholder="Guest-XXXX"
              className={`w-full rounded-lg border bg-[var(--bg)] px-3.5 py-2 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] sm:max-w-xs ${
                nameError ? "border-[var(--error)]" : "border-[var(--border)]"
              }`}
            />
            <button
              type="submit"
              className="inline-flex shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Save Name
            </button>
          </div>

          {nameError ? (
            <p
              id="guest-name-error"
              role="alert"
              className="text-xs font-medium text-[var(--error)]"
            >
              {nameError}
            </p>
          ) : null}

          {savedNotice ? (
            <p role="status" className="text-xs font-medium text-[var(--accent)]">
              {savedNotice}
            </p>
          ) : null}
        </form>

        {/* Live HUD, Caret Motion & Audio Toggles */}
        <div className="space-y-3">
          <h3 className="text-sm font-medium text-[var(--text)]">
            Caret Motion, Live HUD &amp; Audio
          </h3>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            <ToggleRow
              label="Smooth Caret"
              description="Glide the caret smoothly between characters while typing."
              checked={visual.smoothCaret}
              onToggle={() =>
                updateVisual({ smoothCaret: !visual.smoothCaret })
              }
            />
            <ToggleRow
              label="Other Players' Carets"
              description="Show other racers' live inline carets inside the typing prompt during multiplayer races."
              checked={visual.showRivalCursors ?? true}
              onToggle={() =>
                updateVisual({
                  showRivalCursors: !(visual.showRivalCursors ?? true),
                })
              }
            />
            <ToggleRow
              label="Live WPM"
              description="Display real-time Net WPM in the top sprint HUD."
              checked={visual.showLiveWpm}
              onToggle={() =>
                updateVisual({ showLiveWpm: !visual.showLiveWpm })
              }
            />
            <ToggleRow
              label="Live Accuracy"
              description="Display live accuracy percentage during active sprints."
              checked={visual.showLiveAccuracy}
              onToggle={() =>
                updateVisual({ showLiveAccuracy: !visual.showLiveAccuracy })
              }
            />
            <ToggleRow
              label="Keystroke Sound"
              description="Synthesized subtle mechanical key-click via Web Audio API."
              checked={visual.soundEnabled}
              onToggle={handleToggleSound}
              extraAction={
                <button
                  type="button"
                  onClick={handleTestSoundClick}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] font-medium text-[var(--muted)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  Test sound
                </button>
              }
            />
          </div>

          {quackUnlockNotice ? (
            <p
              role="status"
              data-testid="quack-unlock-toast"
              className="rounded-lg border border-[var(--accent)]/50 bg-[var(--accent)]/10 px-3.5 py-2 text-xs font-semibold text-[var(--accent)]"
            >
              {quackUnlockNotice}
            </p>
          ) : null}

          {/* Keystroke Sound Pack Selector */}
          <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/35 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--text)]">
                Keystroke Sound Pack
              </span>
              {!canCustomizeLayout ? (
                <Link
                  href="/support"
                  className="text-[11px] font-medium text-amber-300 hover:underline"
                >
                  Unlock 4 supporter packs →
                </Link>
              ) : null}
            </div>
            <div
              role="group"
              aria-label="Keystroke sound pack"
              className="flex flex-wrap gap-2"
            >
              {SOUND_PACK_OPTIONS.filter(
                (pack) => !pack.secret || quackUnlocked,
              ).map((pack) => {
                const isLocked =
                  Boolean(pack.supporterOnly) && !canCustomizeLayout;
                const isSelected = !isLocked && activeSoundPack === pack.id;
                return (
                  <button
                    key={pack.id}
                    type="button"
                    disabled={isLocked}
                    data-sound-pack={pack.id}
                    aria-pressed={isSelected}
                    onClick={() => updateSoundPack(pack.id)}
                    title={pack.description}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      isLocked
                        ? "cursor-not-allowed border-[var(--border)] bg-[var(--bg)]/40 text-[var(--muted)] opacity-60"
                        : isSelected
                          ? "border-[var(--accent)] bg-[var(--surface)] text-[var(--accent)]"
                          : "border-[var(--border)] bg-[var(--bg)]/60 text-[var(--text)] hover:border-[var(--accent)]/50"
                    }`}
                  >
                    <span>{pack.label}</span>
                    {pack.secret ? (
                      <span className="rounded bg-amber-400/15 px-1 py-0.5 text-[9px] font-semibold uppercase text-amber-300">
                        Secret
                      </span>
                    ) : isLocked ? (
                      <span className="text-[9px] uppercase text-amber-300">
                        Pro
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Supporter / Donor Badge Visibility */}
          {canCustomizeLayout || isDonor ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/35 p-3.5">
              <div>
                <div className="text-xs font-medium text-[var(--text)]">
                  Supporter &amp; Donor Badge
                </div>
                <p className="text-[11px] text-[var(--muted)]">
                  Choose which badge displays on leaderboards, lobbies, and podiums.
                </p>
              </div>
              <div
                role="group"
                aria-label="Badge display preference"
                className="flex flex-wrap gap-1.5"
              >
                {BADGE_PREFERENCE_OPTIONS.map((option) => {
                  const activePref = visual.badgePreference ?? "auto";
                  const isSelected = activePref === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() =>
                        updateVisual({ badgePreference: option.id })
                      }
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        isSelected
                          ? "border-[var(--accent)] bg-[var(--surface)] text-[var(--accent)]"
                          : "border-[var(--border)] bg-[var(--bg)]/60 text-[var(--muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>

        {user ? (
          <div className="space-y-3">
            <h3 className="text-sm font-medium text-[var(--text)]">
              Profile Privacy
            </h3>
            <ToggleRow
              label="Public Profile & History"
              description="Allow other players to view your public profile, personal bests, and recent solo/public matches."
              checked={profilePublic}
              disabled={isUpdatingPrivacy}
              onToggle={() => void handleToggleProfilePrivacy()}
            />
            {privacyError ? (
              <p
                role="alert"
                className="text-xs font-medium text-[var(--error)]"
              >
                {privacyError}
              </p>
            ) : null}
            {privacyNotice ? (
              <p
                role="status"
                className="text-xs font-medium text-[var(--accent)]"
              >
                {privacyNotice}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
