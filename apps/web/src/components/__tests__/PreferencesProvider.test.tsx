import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BUILT_IN_LAYOUT_PRESETS,
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_VISUAL_SETTINGS,
} from "@typing-game/shared";
import { PreferencesProvider, usePreferences } from "../PreferencesProvider";
import { STORAGE_KEYS } from "../../lib/storage";

function Harness() {
  const prefs = usePreferences();

  return (
    <div>
      <span data-testid="plan">{prefs.plan}</span>
      <span data-testid="theme">{prefs.visual.theme}</span>
      <span data-testid="font">{prefs.visual.fontFamily}</span>
      <span data-testid="size">{prefs.visual.fontSize}</span>
      <span data-testid="guest-name">{prefs.guest.displayName}</span>
      <span data-testid="layout-preset">{prefs.layout.presetId}</span>
      <span data-testid="active-width">{prefs.activeLayout.typingBoxWidth}</span>
      <span data-testid="active-preset">{prefs.activeLayout.presetId}</span>
      <span data-testid="is-previewing">{String(prefs.isPreviewingPro)}</span>

      <button
        type="button"
        onClick={() =>
          prefs.updateVisual({ theme: "nord", fontFamily: "fira-code", fontSize: "lg" })
        }
      >
        Set Nord
      </button>
      <button type="button" onClick={() => prefs.startProPreview()}>
        Start Preview
      </button>
      <button
        type="button"
        onClick={() => prefs.updatePreviewLayout({ typingBoxWidth: "narrow" })}
      >
        Narrow Preview
      </button>
      <button type="button" onClick={() => prefs.cancelProPreview()}>
        Cancel Preview
      </button>
      <button type="button" onClick={() => prefs.selectFreePreset("arena")}>
        Select Arena
      </button>
      <button type="button" onClick={() => prefs.updateGuestName("TypeMaster")}>
        Rename Guest
      </button>
    </div>
  );
}

describe("PreferencesProvider", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.font;
    delete document.documentElement.dataset.size;
  });

  it("applies default obsidian theme and updates documentElement dataset attributes on updateVisual", () => {
    render(
      <PreferencesProvider>
        <Harness />
      </PreferencesProvider>,
    );

    expect(screen.getByTestId("plan")).toHaveTextContent("free");
    expect(screen.getByTestId("theme")).toHaveTextContent(DEFAULT_VISUAL_SETTINGS.theme);
    expect(document.documentElement.dataset.theme).toBe("obsidian");
    expect(document.documentElement.dataset.font).toBe("jetbrains-mono");
    expect(document.documentElement.dataset.size).toBe("md");

    act(() => {
      screen.getByRole("button", { name: "Set Nord" }).click();
    });

    expect(screen.getByTestId("theme")).toHaveTextContent("nord");
    expect(document.documentElement.dataset.theme).toBe("nord");
    expect(document.documentElement.dataset.font).toBe("fira-code");
    expect(document.documentElement.dataset.size).toBe("lg");

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.visual) ?? "{}");
    expect(stored.theme).toBe("nord");
  });

  it("supports Pro layout preview edits without mutating saved layout and restores on cancel", () => {
    render(
      <PreferencesProvider>
        <Harness />
      </PreferencesProvider>,
    );

    expect(screen.getByTestId("is-previewing")).toHaveTextContent("false");
    expect(screen.getByTestId("active-width")).toHaveTextContent(
      DEFAULT_LAYOUT_CONFIG.typingBoxWidth,
    );

    act(() => {
      screen.getByRole("button", { name: "Start Preview" }).click();
    });
    expect(screen.getByTestId("is-previewing")).toHaveTextContent("true");

    act(() => {
      screen.getByRole("button", { name: "Narrow Preview" }).click();
    });
    expect(screen.getByTestId("active-width")).toHaveTextContent("narrow");
    expect(screen.getByTestId("active-preset")).toHaveTextContent("custom");
    expect(screen.getByTestId("layout-preset")).toHaveTextContent("minimal");
    expect(localStorage.getItem(STORAGE_KEYS.layout)).toBeNull();

    act(() => {
      screen.getByRole("button", { name: "Cancel Preview" }).click();
    });
    expect(screen.getByTestId("is-previewing")).toHaveTextContent("false");
    expect(screen.getByTestId("active-width")).toHaveTextContent(
      DEFAULT_LAYOUT_CONFIG.typingBoxWidth,
    );
    expect(screen.getByTestId("active-preset")).toHaveTextContent("minimal");
  });

  it("selectFreePreset updates layout and persists it to localStorage", () => {
    render(
      <PreferencesProvider>
        <Harness />
      </PreferencesProvider>,
    );

    act(() => {
      screen.getByRole("button", { name: "Select Arena" }).click();
    });

    expect(screen.getByTestId("layout-preset")).toHaveTextContent("arena");
    expect(screen.getByTestId("active-width")).toHaveTextContent(
      BUILT_IN_LAYOUT_PRESETS.arena.typingBoxWidth,
    );

    const persisted = JSON.parse(localStorage.getItem(STORAGE_KEYS.layout) ?? "{}");
    expect(persisted).toEqual(BUILT_IN_LAYOUT_PRESETS.arena);
  });

  it("hydrates pre-existing visual and layout preferences from localStorage and updates guest name", () => {
    localStorage.setItem(
      STORAGE_KEYS.visual,
      JSON.stringify({ ...DEFAULT_VISUAL_SETTINGS, theme: "paper" }),
    );
    localStorage.setItem(
      STORAGE_KEYS.layout,
      JSON.stringify(BUILT_IN_LAYOUT_PRESETS.arena),
    );

    render(
      <PreferencesProvider>
        <Harness />
      </PreferencesProvider>,
    );

    expect(screen.getByTestId("theme")).toHaveTextContent("paper");
    expect(document.documentElement.dataset.theme).toBe("paper");
    expect(screen.getByTestId("layout-preset")).toHaveTextContent("arena");

    act(() => {
      screen.getByRole("button", { name: "Rename Guest" }).click();
    });
    expect(screen.getByTestId("guest-name")).toHaveTextContent("TypeMaster");
  });
});
