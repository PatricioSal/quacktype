"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BUILT_IN_LAYOUT_PRESETS,
  type LayoutConfig,
} from "@typing-game/shared";
import { usePreferences } from "./PreferencesProvider";

const BUILT_IN_PRESET_CARDS: readonly {
  id: "minimal" | "arena";
  label: string;
  description: string;
}[] = [
  {
    id: "minimal",
    label: "Minimal",
    description:
      "Distraction-free standard width, compact HUD, hidden race track, bottom sparkline.",
  },
  {
    id: "arena",
    label: "Arena",
    description:
      "Competitive wide canvas, top race track, sidebar sparkline, detailed telemetry HUD.",
  },
];

const RACE_TRACK_OPTIONS: readonly {
  value: LayoutConfig["raceTrackPosition"];
  label: string;
}[] = [
  { value: "top", label: "Top" },
  { value: "right", label: "Right" },
  { value: "inline-only", label: "Inline Only" },
  { value: "hidden", label: "Hidden" },
];

const BOX_WIDTH_OPTIONS: readonly {
  value: LayoutConfig["typingBoxWidth"];
  label: string;
}[] = [
  { value: "narrow", label: "Narrow" },
  { value: "standard", label: "Standard" },
  { value: "wide", label: "Wide" },
];

const SPARKLINE_OPTIONS: readonly {
  value: LayoutConfig["sparklinePosition"];
  label: string;
}[] = [
  { value: "bottom", label: "Bottom" },
  { value: "sidebar", label: "Sidebar" },
  { value: "hidden", label: "Hidden" },
];

const RIVAL_DISPLAY_OPTIONS: readonly {
  value: LayoutConfig["rivalDisplay"];
  label: string;
}[] = [
  { value: "bars", label: "Progress Bars" },
  { value: "inline-cursors", label: "Inline Cursors" },
  { value: "both", label: "Both" },
];

const HUD_DENSITY_OPTIONS: readonly {
  value: LayoutConfig["hudDensity"];
  label: string;
}[] = [
  { value: "compact", label: "Compact" },
  { value: "standard", label: "Standard" },
  { value: "detailed", label: "Detailed" },
];

const WIREFRAME_WIDTH_CLASS: Record<LayoutConfig["typingBoxWidth"], string> = {
  narrow: "w-3/5 mx-auto",
  standard: "w-4/5 mx-auto",
  wide: "w-full",
};

interface SegmentedControlProps<T extends string> {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  disabled: boolean;
  onChange: (value: T) => void;
}

function SegmentedControl<T extends string>({
  label,
  options,
  value,
  disabled,
  onChange,
}: SegmentedControlProps<T>) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[var(--text)]">{label}</span>
        {disabled ? (
          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--muted)]">
            Pro
          </span>
        ) : null}
      </div>
      <div
        role="group"
        aria-label={label}
        className="flex flex-wrap gap-1.5"
      >
        {options.map((option) => {
          const isSelected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              disabled={disabled}
              aria-pressed={isSelected}
              onClick={() => onChange(option.value)}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                isSelected
                  ? "border-[var(--accent)] bg-[var(--surface-alt)] text-[var(--accent)]"
                  : "border-[var(--border)] bg-[var(--bg)]/60 text-[var(--muted)] hover:border-[var(--accent)]/50 hover:text-[var(--text)]"
              } disabled:cursor-not-allowed disabled:opacity-55`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function WireframePreview({
  layout,
  isPreviewingPro,
}: {
  layout: LayoutConfig;
  isPreviewingPro: boolean;
}) {
  const showSideColumn =
    layout.raceTrackPosition === "right" || layout.sparklinePosition === "sidebar";
  const showInlineCursor =
    layout.raceTrackPosition === "inline-only" ||
    layout.rivalDisplay === "inline-cursors" ||
    layout.rivalDisplay === "both";
  const showProgressBars =
    layout.rivalDisplay === "bars" || layout.rivalDisplay === "both";

  return (
    <div
      data-testid="layout-wireframe-preview"
      data-preview-preset={layout.presetId}
      data-preview-race-track={layout.raceTrackPosition}
      data-preview-box-width={layout.typingBoxWidth}
      data-preview-sparkline={layout.sparklinePosition}
      data-preview-rival-display={layout.rivalDisplay}
      data-preview-hud-density={layout.hudDensity}
      className="flex h-full flex-col justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4"
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[var(--text)]">
              Live Arena Wireframe
            </span>
            <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--accent)]">
              {isPreviewingPro ? "Preview · Custom" : layout.presetId}
            </span>
          </div>
          <span className="font-mono text-[10px] text-[var(--muted)]">
            width: {layout.typingBoxWidth}
          </span>
        </div>

        {/* Miniature Arena Canvas */}
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
          <div className={`space-y-2.5 transition-all ${WIREFRAME_WIDTH_CLASS[layout.typingBoxWidth]}`}>
            {/* Mini HUD Bar */}
            <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-1.5">
              <div className="flex items-center gap-2 text-[10px] font-mono">
                <span className="text-[var(--accent)]">98 WPM</span>
                <span className="text-[var(--text)]">99%</span>
                {layout.hudDensity !== "compact" ? (
                  <span className="text-[var(--muted)]">0:14</span>
                ) : null}
                {layout.hudDensity === "detailed" ? (
                  <span className="text-[var(--muted)]">68%</span>
                ) : null}
              </div>
              <span className="font-mono text-[9px] uppercase tracking-wider text-[var(--muted)]">
                HUD: {layout.hudDensity}
              </span>
            </div>

            {/* Top Race Track */}
            {layout.raceTrackPosition === "top" ? (
              <div className="space-y-1 rounded-md border border-dashed border-[var(--accent)]/40 bg-[var(--bg)]/60 px-2.5 py-2">
                <div className="flex items-center justify-between text-[9px] font-mono text-[var(--muted)]">
                  <span>Race Track · top</span>
                  <span>{layout.rivalDisplay}</span>
                </div>
                {showProgressBars ? (
                  <div className="space-y-1" aria-hidden="true">
                    <div className="h-1.5 w-4/5 rounded-full bg-[var(--accent)]/70" />
                    <div className="h-1.5 w-3/5 rounded-full bg-[var(--border)]" />
                  </div>
                ) : (
                  <div className="text-[10px] text-[var(--muted)]">
                    Inline rival markers active
                  </div>
                )}
              </div>
            ) : null}

            {/* Inline-Only Race Indicator */}
            {layout.raceTrackPosition === "inline-only" ? (
              <div className="flex items-center justify-between rounded-md border border-dashed border-[var(--border)] bg-[var(--bg)]/40 px-2.5 py-1 text-[9px] font-mono text-[var(--muted)]">
                <span>Race Track · inline-only</span>
                <span className="text-[var(--accent)]">rivals in prompt</span>
              </div>
            ) : null}

            {/* Main Typing Box + Optional Right Column */}
            <div
              className={
                showSideColumn
                  ? "grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2"
                  : "block"
              }
            >
              <div className="space-y-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-3">
                <div className="flex items-center justify-between text-[9px] font-mono text-[var(--muted)]">
                  <span>Typing Prompt</span>
                  {showInlineCursor ? (
                    <span className="text-[var(--accent)]">┃ rival cursor</span>
                  ) : null}
                </div>
                <div className="space-y-1.5 pt-0.5" aria-hidden="true">
                  <div className="flex items-center gap-1">
                    <div className="h-1.5 w-10 rounded-full bg-[var(--text)]/70" />
                    <div className="h-2.5 w-0.5 rounded-full bg-[var(--caret)]" />
                    <div className="h-1.5 w-14 rounded-full bg-[var(--muted)]/40" />
                    {showInlineCursor ? (
                      <div className="h-2.5 w-0.5 rounded-full bg-[var(--error)]/80" />
                    ) : null}
                    <div className="h-1.5 w-8 rounded-full bg-[var(--muted)]/40" />
                  </div>
                  <div className="h-1.5 w-5/6 rounded-full bg-[var(--muted)]/35" />
                  <div className="h-1.5 w-2/3 rounded-full bg-[var(--muted)]/25" />
                </div>
              </div>

              {showSideColumn ? (
                <div className="flex flex-col gap-1.5">
                  {layout.raceTrackPosition === "right" ? (
                    <div className="flex-1 space-y-1 rounded-md border border-dashed border-[var(--accent)]/40 bg-[var(--bg)]/60 p-2">
                      <div className="font-mono text-[9px] text-[var(--accent)]">
                        Track · right
                      </div>
                      {showProgressBars ? (
                        <div className="space-y-1" aria-hidden="true">
                          <div className="h-1 w-full rounded-full bg-[var(--accent)]/70" />
                          <div className="h-1 w-2/3 rounded-full bg-[var(--border)]" />
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {layout.sparklinePosition === "sidebar" ? (
                    <div className="flex-1 space-y-1 rounded-md border border-[var(--border)] bg-[var(--surface-alt)] p-2">
                      <div className="font-mono text-[9px] text-[var(--muted)]">
                        Sparkline
                      </div>
                      <svg
                        viewBox="0 0 60 22"
                        className="h-5 w-full"
                        aria-hidden="true"
                      >
                        <polyline
                          fill="none"
                          stroke="var(--accent)"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points="2,18 14,13 26,15 38,8 50,10 58,4"
                        />
                      </svg>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* Bottom Sparkline */}
            {layout.sparklinePosition === "bottom" ? (
              <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--surface-alt)]/70 px-2.5 py-1.5">
                <span className="font-mono text-[9px] text-[var(--muted)]">
                  Sparkline · bottom
                </span>
                <svg
                  viewBox="0 0 90 18"
                  className="h-4 w-24"
                  aria-hidden="true"
                >
                  <polyline
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points="2,14 18,10 34,12 52,6 70,8 88,3"
                  />
                </svg>
              </div>
            ) : null}
          </div>
        </div>

        {/* Active Config Summary Chips */}
        <dl className="grid grid-cols-2 gap-1.5 text-[11px] sm:grid-cols-3">
          <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5">
            <dt className="text-[10px] text-[var(--muted)]">Race Track</dt>
            <dd className="font-mono font-medium text-[var(--text)]">
              {layout.raceTrackPosition}
            </dd>
          </div>
          <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5">
            <dt className="text-[10px] text-[var(--muted)]">Sparkline</dt>
            <dd className="font-mono font-medium text-[var(--text)]">
              {layout.sparklinePosition}
            </dd>
          </div>
          <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5">
            <dt className="text-[10px] text-[var(--muted)]">Rivals</dt>
            <dd className="font-mono font-medium text-[var(--text)]">
              {layout.rivalDisplay}
            </dd>
          </div>
        </dl>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
        <span className="text-[11px] text-[var(--muted)]">
          {isPreviewingPro
            ? "Preview carries over to Solo Arena."
            : "Try this layout live right now."}
        </span>
        <Link
          href="/"
          className="inline-flex items-center gap-1 rounded-md border border-[var(--accent)]/50 bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--surface-alt)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <span>Test in Solo Arena →</span>
        </Link>
      </div>
    </div>
  );
}

/**
 * Modular layout preset switcher and Pro Layout Customizer with an interactive
 * live preview sandbox and accessible entitlement gate modal.
 */
export function LayoutCustomizer() {
  const {
    layout,
    activeLayout,
    isPreviewingPro,
    startProPreview,
    updatePreviewLayout,
    cancelProPreview,
    selectFreePreset,
    saveCustomLayout,
    plan,
  } = usePreferences();

  const [isProModalOpen, setIsProModalOpen] = useState(false);
  const [isSavingCustomLayout, setIsSavingCustomLayout] = useState(false);
  const [saveStatus, setSaveStatus] = useState<{
    type: "saved" | "error";
    message: string;
  } | null>(null);
  const saveButtonRef = useRef<HTMLButtonElement | null>(null);
  const keepPreviewingRef = useRef<HTMLButtonElement | null>(null);

  const canEditCustom = plan === "pro" || isPreviewingPro;

  const closeModal = useCallback(() => {
    setIsProModalOpen(false);
    saveButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!isProModalOpen) {
      return;
    }

    keepPreviewingRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeModal();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isProModalOpen, closeModal]);

  const handleSaveCustomLayout = async () => {
    if (plan !== "pro") {
      setIsProModalOpen(true);
      return;
    }

    setIsSavingCustomLayout(true);
    setSaveStatus(null);
    const result = await saveCustomLayout(activeLayout);
    setIsSavingCustomLayout(false);

    if (result.ok) {
      setSaveStatus({ type: "saved", message: "Custom layout saved." });
    } else {
      setSaveStatus({
        type: "error",
        message: result.error ?? "Could not save custom layout.",
      });
    }
  };

  const handleUpdatePreviewLayout = (patch: Partial<LayoutConfig>) => {
    setSaveStatus(null);
    updatePreviewLayout(patch);
  };

  const handleSelectFreePreset = (presetId: "minimal" | "arena") => {
    setSaveStatus(null);
    selectFreePreset(presetId);
  };

  const handleCancelProPreview = () => {
    setSaveStatus(null);
    cancelProPreview();
  };

  const handleExitPreviewFromModal = () => {
    setIsProModalOpen(false);
    handleCancelProPreview();
  };

  return (
    <section
      aria-labelledby="layout-customizer-heading"
      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-7"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="layout-customizer-heading"
              className="text-lg font-semibold tracking-tight text-[var(--text)]"
            >
              Modular Layout Customizer
            </h2>
            <span className="inline-flex items-center rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent)]">
              {plan === "pro" ? "Pro Plan" : "Free Plan · Pro Sandbox"}
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Switch between 2 built-in free presets or preview all 5 modular Pro
            layout controls live.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {plan === "pro" ? (
            <>
              <button
                ref={saveButtonRef}
                type="button"
                disabled={isSavingCustomLayout}
                onClick={() => void handleSaveCustomLayout()}
                className="inline-flex items-center rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSavingCustomLayout ? "Saving…" : "Save Custom Layout"}
              </button>
              {isPreviewingPro ? (
                <button
                  type="button"
                  disabled={isSavingCustomLayout}
                  onClick={handleCancelProPreview}
                  className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Exit Preview
                </button>
              ) : null}
            </>
          ) : !isPreviewingPro ? (
            <button
              type="button"
              onClick={startProPreview}
              className="inline-flex items-center rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Preview Pro Layout
            </button>
          ) : (
            <>
              <button
                ref={saveButtonRef}
                type="button"
                onClick={() => void handleSaveCustomLayout()}
                className="inline-flex items-center rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Save Custom Layout
              </button>
              <button
                type="button"
                onClick={handleCancelProPreview}
                className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Exit Preview
              </button>
            </>
          )}
        </div>
      </div>

      {saveStatus ? (
        <div
          role={saveStatus.type === "error" ? "alert" : "status"}
          data-testid="custom-layout-save-status"
          className={
            saveStatus.type === "error"
              ? "mt-4 rounded-lg border border-[var(--error)]/40 bg-[var(--error)]/10 px-4 py-2.5 text-xs font-medium text-[var(--error)]"
              : "mt-4 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-4 py-2.5 text-xs font-medium text-[var(--accent)]"
          }
        >
          {saveStatus.message}
        </div>
      ) : null}

      {isPreviewingPro && plan !== "pro" ? (
        <div
          role="status"
          className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-4 py-2.5 text-xs text-[var(--text)]"
        >
          <span>
            <strong>Pro Preview Sandbox active</strong> — experimenting live
            without overwriting your saved free preset ({layout.presetId}).
          </span>
        </div>
      ) : null}

      {/* Built-in Free Presets */}
      <div className="mt-6 space-y-2.5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-medium text-[var(--text)]">
            Built-In Free Presets
          </h3>
          <span className="text-xs text-[var(--muted)]">
            Saved preset:{" "}
            <span className="font-mono text-[var(--text)]">
              {layout.presetId}
            </span>
          </span>
        </div>

        <div
          role="group"
          aria-label="Built-in presets"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          {BUILT_IN_PRESET_CARDS.map((preset) => {
            const config = BUILT_IN_LAYOUT_PRESETS[preset.id];
            const isSelected = !isPreviewingPro && layout.presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleSelectFreePreset(preset.id)}
                className={`flex flex-col items-start gap-2 rounded-lg border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  isSelected
                    ? "border-[var(--accent)] bg-[var(--surface-alt)]"
                    : "border-[var(--border)] bg-[var(--bg)]/60 hover:border-[var(--accent)]/50"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[var(--text)]">
                    {preset.label}
                  </span>
                  <span className="rounded bg-[var(--surface)] px-2 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                    {config.typingBoxWidth} · {config.hudDensity}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[var(--muted)]">
                  {preset.description}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Modular Pro Controls + Live Visual Wireframe Preview */}
      <div className="mt-7 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--surface-alt)]/30 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-[var(--text)]">
              Modular Layout Controls
            </h3>
            {!canEditCustom ? (
              <span className="text-[11px] text-[var(--muted)]">
                Click &ldquo;Preview Pro Layout&rdquo; to unlock
              </span>
            ) : plan === "pro" ? (
              <span className="text-[11px] font-medium text-[var(--accent)]">
                Pro Controls Unlocked
              </span>
            ) : (
              <span className="text-[11px] font-medium text-[var(--accent)]">
                Interactive Sandbox Unlocked
              </span>
            )}
          </div>

          <div className="space-y-4">
            <SegmentedControl
              label="Race track position"
              options={RACE_TRACK_OPTIONS}
              value={activeLayout.raceTrackPosition}
              disabled={!canEditCustom}
              onChange={(raceTrackPosition) =>
                handleUpdatePreviewLayout({ raceTrackPosition })
              }
            />

            <SegmentedControl
              label="Typing box width"
              options={BOX_WIDTH_OPTIONS}
              value={activeLayout.typingBoxWidth}
              disabled={!canEditCustom}
              onChange={(typingBoxWidth) =>
                handleUpdatePreviewLayout({ typingBoxWidth })
              }
            />

            <SegmentedControl
              label="Sparkline position"
              options={SPARKLINE_OPTIONS}
              value={activeLayout.sparklinePosition}
              disabled={!canEditCustom}
              onChange={(sparklinePosition) =>
                handleUpdatePreviewLayout({ sparklinePosition })
              }
            />

            <SegmentedControl
              label="Rival display"
              options={RIVAL_DISPLAY_OPTIONS}
              value={activeLayout.rivalDisplay}
              disabled={!canEditCustom}
              onChange={(rivalDisplay) =>
                handleUpdatePreviewLayout({ rivalDisplay })
              }
            />

            <SegmentedControl
              label="HUD density"
              options={HUD_DENSITY_OPTIONS}
              value={activeLayout.hudDensity}
              disabled={!canEditCustom}
              onChange={(hudDensity) =>
                handleUpdatePreviewLayout({ hudDensity })
              }
            />
          </div>
        </div>

        <WireframePreview
          layout={activeLayout}
          isPreviewingPro={isPreviewingPro}
        />
      </div>

      {/* Accessible Pro Entitlement Modal */}
      {isProModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeModal();
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pro-layout-modal-title"
            aria-describedby="pro-layout-modal-description"
            className="w-full max-w-md rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <span className="inline-flex items-center rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                  Pro Tier · Phase 2
                </span>
                <h3
                  id="pro-layout-modal-title"
                  className="mt-2.5 text-lg font-semibold tracking-tight text-[var(--text)]"
                >
                  Pro Layout — Coming Soon
                </h3>
              </div>

              <button
                type="button"
                aria-label="Close modal"
                onClick={closeModal}
                className="rounded-md border border-[var(--border)] bg-[var(--surface-alt)] px-2 py-1 text-xs font-medium text-[var(--muted)] transition-colors hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                ✕
              </button>
            </div>

            <p
              id="pro-layout-modal-description"
              className="mt-3 text-sm leading-relaxed text-[var(--muted)]"
            >
              Persisting custom modular layouts and saving up to{" "}
              <strong className="font-medium text-[var(--text)]">
                5 named presets
              </strong>{" "}
              across devices is part of the upcoming Pro tier. Your saved free
              preset remains untouched, and you can continue testing your
              previewed layout right now in the Solo Arena.
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={handleExitPreviewFromModal}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Exit Preview
              </button>
              <button
                ref={keepPreviewingRef}
                type="button"
                onClick={closeModal}
                className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Keep Previewing
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
