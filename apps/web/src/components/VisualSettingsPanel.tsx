"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import {
  DisplayNameSchema,
  THEMES,
  type CaretStyle,
  type FontFamily,
  type FontSize,
  type ThemeId,
} from "@typing-game/shared";
import { usePreferences } from "./PreferencesProvider";
import { playKeyClick } from "../lib/sound";

const THEME_OPTIONS: readonly {
  id: ThemeId;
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
    fontCss: "var(--font-jetbrains-mono), ui-monospace, SFMono-Regular, Menlo, monospace",
  },
  {
    id: "fira-code",
    label: "Fira Code",
    sample: "Aa 01",
    fontCss: "var(--font-fira-code), ui-monospace, SFMono-Regular, Menlo, monospace",
  },
  {
    id: "inter",
    label: "Inter",
    sample: "Aa 01",
    fontCss: "var(--font-inter), ui-sans-serif, system-ui, -apple-system, sans-serif",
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
  extraAction?: React.ReactNode;
}

function ToggleRow({
  label,
  description,
  checked,
  onToggle,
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
          onClick={onToggle}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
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
 * Free visual preferences panel covering themes, typography, caret style,
 * live HUD toggles, Web Audio key clicks, and guest display name editing.
 */
export function VisualSettingsPanel() {
  const { guest, updateGuestName, visual, updateVisual } = usePreferences();

  const [draftName, setDraftName] = useState<string>(guest.displayName);
  const [nameError, setNameError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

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
      playKeyClick("normal");
    }
  };

  return (
    <section
      aria-labelledby="visual-settings-heading"
      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-7"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--border)] pb-4">
        <div>
          <h2
            id="visual-settings-heading"
            className="text-lg font-semibold tracking-tight text-[var(--text)]"
          >
            Visual Settings &amp; Profile
          </h2>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Free · Applied instantly and persisted locally in your browser.
          </p>
        </div>
        <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--muted)]">
          Always Free
        </span>
      </div>

      <div className="mt-6 space-y-7">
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

        {/* Themes */}
        <div className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-medium text-[var(--text)]">Theme</h3>
            <span className="text-xs text-[var(--muted)]">
              {THEMES[visual.theme].name}
            </span>
          </div>

          <div
            role="group"
            aria-label="Theme"
            className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5"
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
                  className={`flex flex-col items-start gap-2.5 rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                    isSelected
                      ? "border-[var(--accent)] bg-[var(--surface-alt)]"
                      : "border-[var(--border)] bg-[var(--bg)]/60 hover:border-[var(--accent)]/50"
                  }`}
                >
                  <div
                    className="flex w-full items-center gap-1.5 rounded-md border p-1.5"
                    style={{
                      backgroundColor: palette.bg,
                      borderColor: palette.border,
                    }}
                    aria-hidden="true"
                  >
                    <span
                      data-swatch="surface"
                      className="h-3.5 w-3.5 rounded-sm border"
                      style={{
                        backgroundColor: palette.surface,
                        borderColor: palette.border,
                      }}
                    />
                    <span
                      data-swatch="accent"
                      className="h-3.5 w-3.5 rounded-sm"
                      style={{ backgroundColor: palette.accent }}
                    />
                    <span
                      data-swatch="text"
                      className="h-3.5 w-3.5 rounded-sm"
                      style={{ backgroundColor: palette.text }}
                    />
                    <span
                      data-swatch="error"
                      className="h-3.5 w-3.5 rounded-sm"
                      style={{ backgroundColor: palette.error }}
                    />
                  </div>
                  <div className="w-full">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-[var(--text)]">
                        {option.label}
                      </span>
                      {isSelected ? (
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                        />
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-[11px] text-[var(--muted)]">
                      {option.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Typing Text Box Preview */}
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
              <span className="font-medium text-[var(--muted)]">Live Text Preview</span>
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
                  className="font-mono font-semibold tabular-nums text-[var(--text)]"
                >
                  97.4%
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted)]">
              <span>{THEMES[visual.theme].name}</span>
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
                visual.smoothCaret ? "transition-all duration-100 ease-out" : ""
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

        {/* Typography & Caret */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="space-y-2.5">
            <h3 className="text-sm font-medium text-[var(--text)]">Font Family</h3>
            <div
              role="group"
              aria-label="Font family"
              className="grid grid-cols-1 gap-2"
            >
              {FONT_OPTIONS.map((font) => {
                const isSelected = visual.fontFamily === font.id;
                return (
                  <button
                    key={font.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => updateVisual({ fontFamily: font.id })}
                    className={`flex items-center justify-between rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      isSelected
                        ? "border-[var(--accent)] bg-[var(--surface-alt)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--bg)]/60 text-[var(--text)] hover:border-[var(--accent)]/50"
                    }`}
                  >
                    <span>{font.label}</span>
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

          <div className="space-y-2.5">
            <h3 className="text-sm font-medium text-[var(--text)]">Font Size</h3>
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
                    className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      isSelected
                        ? "border-[var(--accent)] bg-[var(--surface-alt)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--bg)]/60 text-[var(--text)] hover:border-[var(--accent)]/50"
                    }`}
                  >
                    <span className="font-mono text-[11px] uppercase opacity-75">
                      {size.tag}
                    </span>
                    <span>{size.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-sm font-medium text-[var(--text)]">Caret Style</h3>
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
                    className={`flex flex-col items-center justify-center gap-1.5 rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      isSelected
                        ? "border-[var(--accent)] bg-[var(--surface-alt)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--bg)]/60 text-[var(--text)] hover:border-[var(--accent)]/50"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="flex h-5 items-center justify-center font-mono text-sm"
                    >
                      {caret.id === "bar" ? (
                        <span className="inline-block h-4 w-0.5 rounded-full bg-[var(--caret)]" />
                      ) : caret.id === "block" ? (
                        <span className="inline-block h-4 w-2.5 rounded-[2px] bg-[var(--caret)]" />
                      ) : (
                        <span className="inline-block w-3 border-b-2 border-[var(--caret)] pb-1 leading-none">
                          a
                        </span>
                      )}
                    </span>
                    <span>{caret.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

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
              onToggle={() => updateVisual({ smoothCaret: !visual.smoothCaret })}
            />
            <ToggleRow
              label="Live WPM"
              description="Display real-time Net WPM in the top sprint HUD."
              checked={visual.showLiveWpm}
              onToggle={() => updateVisual({ showLiveWpm: !visual.showLiveWpm })}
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
                  onClick={() => playKeyClick("normal")}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] font-medium text-[var(--muted)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  Test sound
                </button>
              }
            />
          </div>
        </div>
      </div>
    </section>
  );
}
