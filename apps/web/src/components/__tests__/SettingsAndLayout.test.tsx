import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BUILT_IN_LAYOUT_PRESETS,
  DEFAULT_VISUAL_SETTINGS,
  THEMES,
  type ThemeId,
} from "@typing-game/shared";
import { PreferencesProvider } from "../PreferencesProvider";
import { VisualSettingsPanel } from "../VisualSettingsPanel";
import { LayoutCustomizer } from "../LayoutCustomizer";
import { AppNav } from "../AppNav";
import { STORAGE_KEYS } from "../../lib/storage";
import * as authClientModule from "../../lib/auth-client";
import * as soundLib from "../../lib/sound";

vi.mock("next/navigation", () => ({
  usePathname: () => "/settings",
}));

function renderSettingsShell() {
  return render(
    <PreferencesProvider>
      <AppNav />
      <main>
        <VisualSettingsPanel />
        <LayoutCustomizer />
      </main>
    </PreferencesProvider>,
  );
}

describe("VisualSettingsPanel & LayoutCustomizer", () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.font;
    delete document.documentElement.dataset.size;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders all 5 themes with swatch previews and persists nord, fira-code, lg, block caret, and soundEnabled", () => {
    const playClickSpy = vi.spyOn(soundLib, "playKeyClick").mockImplementation(() => {});

    renderSettingsShell();

    // All 5 themes should be present with color swatch chips.
    const themeGroup = screen.getByRole("group", { name: /theme/i });
    const themeIds: ThemeId[] = ["obsidian", "paper", "nord", "terminal", "warm-sand"];
    for (const id of themeIds) {
      const btn = themeGroup.querySelector(`[data-theme-option="${id}"]`);
      expect(btn).not.toBeNull();
      expect(btn?.querySelectorAll("[data-swatch]").length).toBeGreaterThanOrEqual(3);
      expect(THEMES[id]).toBeDefined();
    }

    // Select theme "nord"
    fireEvent.click(within(themeGroup).getByRole("button", { name: /nord/i }));
    expect(document.documentElement.dataset.theme).toBe("nord");

    // Select font "fira-code"
    const fontGroup = screen.getByRole("group", { name: /font family/i });
    fireEvent.click(within(fontGroup).getByRole("button", { name: /fira code/i }));
    expect(document.documentElement.dataset.font).toBe("fira-code");

    // Select font size "lg"
    const sizeGroup = screen.getByRole("group", { name: /font size/i });
    fireEvent.click(within(sizeGroup).getByRole("button", { name: /large/i }));
    expect(document.documentElement.dataset.size).toBe("lg");

    // Select caret style "block"
    const caretGroup = screen.getByRole("group", { name: /caret style/i });
    fireEvent.click(within(caretGroup).getByRole("button", { name: /block/i }));

    // Toggle soundEnabled on + test sound button + HUD & caret switches
    const soundSwitch = screen.getByRole("switch", { name: /keystroke sound/i });
    expect(soundSwitch).toHaveAttribute("aria-checked", "false");
    fireEvent.click(soundSwitch);
    expect(soundSwitch).toHaveAttribute("aria-checked", "true");
    expect(playClickSpy).toHaveBeenCalledWith("normal");

    fireEvent.click(screen.getByRole("button", { name: /test sound/i }));
    expect(playClickSpy).toHaveBeenCalledTimes(2);

    const smoothCaretSwitch = screen.getByRole("switch", { name: /smooth caret/i });
    const liveWpmSwitch = screen.getByRole("switch", { name: /live wpm/i });
    const liveAccuracySwitch = screen.getByRole("switch", { name: /live accuracy/i });
    fireEvent.click(smoothCaretSwitch);
    fireEvent.click(liveWpmSwitch);
    fireEvent.click(liveAccuracySwitch);

    // Verify persistence to localStorage
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.visual) ?? "{}");
    expect(stored).toMatchObject({
      theme: "nord",
      fontFamily: "fira-code",
      fontSize: "lg",
      caretStyle: "block",
      smoothCaret: false,
      showLiveWpm: false,
      showLiveAccuracy: false,
      soundEnabled: true,
    });
  });

  it("renders a live typing text box preview that reflects theme, font, size, caret style, and HUD toggle changes immediately", () => {
    renderSettingsShell();

    const preview = screen.getByTestId("visual-text-preview");
    expect(preview).toHaveAttribute("data-preview-theme", "obsidian");
    expect(preview).toHaveAttribute("data-preview-font", "jetbrains-mono");
    expect(preview).toHaveAttribute("data-preview-size", "md");
    expect(preview).toHaveAttribute("data-preview-caret", "bar");
    expect(preview).toHaveAttribute("data-preview-smooth-caret", "true");
    expect(within(preview).getByTestId("preview-live-wpm")).toBeInTheDocument();
    expect(within(preview).getByTestId("preview-live-accuracy")).toBeInTheDocument();
    expect(within(preview).getByTestId("preview-caret")).toHaveAttribute("data-caret-style", "bar");

    // Change theme, font, size, caret style, and toggles
    fireEvent.click(
      within(screen.getByRole("group", { name: /theme/i })).getByRole("button", {
        name: /terminal/i,
      }),
    );
    fireEvent.click(
      within(screen.getByRole("group", { name: /font family/i })).getByRole("button", {
        name: /inter/i,
      }),
    );
    fireEvent.click(
      within(screen.getByRole("group", { name: /font size/i })).getByRole("button", {
        name: /large/i,
      }),
    );
    fireEvent.click(
      within(screen.getByRole("group", { name: /caret style/i })).getByRole("button", {
        name: /underline/i,
      }),
    );
    fireEvent.click(screen.getByRole("switch", { name: /smooth caret/i }));
    fireEvent.click(screen.getByRole("switch", { name: /live wpm/i }));
    fireEvent.click(screen.getByRole("switch", { name: /live accuracy/i }));

    expect(preview).toHaveAttribute("data-preview-theme", "terminal");
    expect(preview).toHaveAttribute("data-preview-font", "inter");
    expect(preview).toHaveAttribute("data-preview-size", "lg");
    expect(preview).toHaveAttribute("data-preview-caret", "underline");
    expect(preview).toHaveAttribute("data-preview-smooth-caret", "false");
    expect(within(preview).getByTestId("preview-caret")).toHaveAttribute(
      "data-caret-style",
      "underline",
    );
    expect(within(preview).queryByTestId("preview-live-wpm")).not.toBeInTheDocument();
    expect(within(preview).queryByTestId("preview-live-accuracy")).not.toBeInTheDocument();
  });

  it("validates guest nickname against DisplayNameSchema, shows inline alert on invalid input, and saves valid names", () => {
    renderSettingsShell();

    const input = screen.getByLabelText(/guest display name/i);
    const saveButton = screen.getByRole("button", { name: /save name/i });

    const beforeStored = JSON.parse(localStorage.getItem(STORAGE_KEYS.guest) ?? "{}");

    // Invalid short name "x"
    fireEvent.change(input, { target: { value: "x" } });
    fireEvent.click(saveButton);

    const alert = screen.getByRole("alert");
    expect(alert).toBeInTheDocument();
    expect(input).toHaveAttribute("aria-invalid", "true");

    const afterInvalidShort = JSON.parse(localStorage.getItem(STORAGE_KEYS.guest) ?? "{}");
    expect(afterInvalidShort.displayName).toBe(beforeStored.displayName);

    // Invalid characters "bad<script>"
    fireEvent.change(input, { target: { value: "bad<script>" } });
    fireEvent.click(saveButton);
    expect(screen.getByRole("alert")).toBeInTheDocument();

    // Valid name "TurboTyper"
    fireEvent.change(input, { target: { value: "  TurboTyper  " } });
    fireEvent.click(saveButton);

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(input).toHaveAttribute("aria-invalid", "false");

    const persistedGuest = JSON.parse(localStorage.getItem(STORAGE_KEYS.guest) ?? "{}");
    expect(persistedGuest.displayName).toBe("TurboTyper");

    // AppNav guest badge updates immediately
    const nav = screen.getByRole("navigation", { name: /primary navigation/i });
    expect(within(nav).getByText("TurboTyper")).toBeInTheDocument();
  });

  it("allows free users to switch between built-in minimal and arena presets and persists to localStorage", () => {
    renderSettingsShell();

    const presetGroup = screen.getByRole("group", { name: /built-in presets/i });
    const minimalBtn = within(presetGroup).getByRole("button", { name: /minimal/i });
    const arenaBtn = within(presetGroup).getByRole("button", { name: /arena/i });

    expect(minimalBtn).toHaveAttribute("aria-pressed", "true");
    expect(arenaBtn).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(arenaBtn);
    expect(arenaBtn).toHaveAttribute("aria-pressed", "true");
    expect(minimalBtn).toHaveAttribute("aria-pressed", "false");

    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.layout) ?? "{}")).toEqual(
      BUILT_IN_LAYOUT_PRESETS.arena,
    );

    const wireframe = screen.getByTestId("layout-wireframe-preview");
    expect(wireframe).toHaveAttribute("data-preview-preset", "arena");
    expect(wireframe).toHaveAttribute("data-preview-race-track", "top");
    expect(wireframe).toHaveAttribute("data-preview-box-width", "wide");

    fireEvent.click(minimalBtn);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.layout) ?? "{}")).toEqual(
      BUILT_IN_LAYOUT_PRESETS.minimal,
    );
    expect(wireframe).toHaveAttribute("data-preview-preset", "minimal");
  });

  it("keeps all 5 modular layout controls locked for guests/free users with no Pro Preview mode", () => {
    renderSettingsShell();

    expect(
      screen.queryByRole("button", { name: /preview pro layout/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /save custom layout/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/pro required for custom layouts/i),
    ).toBeInTheDocument();

    const controlGroups = [
      /race track position/i,
      /typing box width/i,
      /sparkline position/i,
      /rival display/i,
      /hud density/i,
    ];

    for (const label of controlGroups) {
      const group = screen.getByRole("group", { name: label });
      for (const button of within(group).getAllByRole("button")) {
        expect(button).toBeDisabled();
      }
    }

    const wireframe = screen.getByTestId("layout-wireframe-preview");
    expect(wireframe).toHaveAttribute("data-preview-preset", "minimal");
    expect(
      screen.getByRole("link", { name: /test in solo arena/i }),
    ).toHaveAttribute("href", "/");
  });

  it("keeps all 5 modular controls locked for signed-in free users while allowing built-in preset switching", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-signed-in-free",
        email: "free@example.com",
        displayName: "FreeTyper",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    const putPayloads: Record<string, unknown>[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url === "/api/preferences" && method === "GET") {
        return new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: BUILT_IN_LAYOUT_PRESETS.minimal,
            displayName: "FreeTyper",
            plan: "free",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url === "/api/preferences" && method === "PUT") {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<
          string,
          unknown
        >;
        putPayloads.push(parsed);
        return new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: parsed.activeLayout ?? BUILT_IN_LAYOUT_PRESETS.minimal,
            displayName: "FreeTyper",
            plan: "free",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    renderSettingsShell();

    expect(screen.getByText(/^Free Plan$/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /preview pro layout/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /save custom layout/i }),
    ).not.toBeInTheDocument();

    for (const label of [
      /race track position/i,
      /typing box width/i,
      /sparkline position/i,
      /rival display/i,
      /hud density/i,
    ]) {
      const group = screen.getByRole("group", { name: label });
      for (const button of within(group).getAllByRole("button")) {
        expect(button).toBeDisabled();
      }
    }

    fireEvent.click(
      within(screen.getByRole("group", { name: /built-in presets/i })).getByRole(
        "button",
        { name: /arena/i },
      ),
    );

    await waitFor(() => {
      expect(putPayloads).toEqual([
        { activeLayout: BUILT_IN_LAYOUT_PRESETS.arena },
      ]);
    });
  });

  it("persists custom layout via PUT /api/preferences for signed-in Pro users and supports resetting unsaved edits", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-pro-layout",
        email: "pro@example.com",
        displayName: "ProTyper",
        image: null,
        plan: "pro",
        role: "user",
      },
      isPending: false,
    });

    const putPayloads: Record<string, unknown>[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const method = init?.method ?? "GET";

      if (url === "/api/preferences" && method === "GET") {
        return new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: BUILT_IN_LAYOUT_PRESETS.minimal,
            displayName: "ProTyper",
            plan: "pro",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url === "/api/preferences" && method === "PUT") {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<
          string,
          unknown
        >;
        putPayloads.push(parsed);
        return new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: parsed.activeLayout ?? BUILT_IN_LAYOUT_PRESETS.minimal,
            displayName: "ProTyper",
            plan: "pro",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    renderSettingsShell();

    // Wait for initial GET /api/preferences hydration
    await waitFor(() => {
      expect(
        within(
          screen.getByRole("group", { name: /race track position/i }),
        ).getByRole("button", { name: /^right$/i }),
      ).toBeEnabled();
    });

    // Customize modular layout controls directly as a Pro user
    fireEvent.click(
      within(
        screen.getByRole("group", { name: /race track position/i }),
      ).getByRole("button", { name: /^right$/i }),
    );
    fireEvent.click(
      within(
        screen.getByRole("group", { name: /typing box width/i }),
      ).getByRole("button", { name: /narrow/i }),
    );

    const wireframe = screen.getByTestId("layout-wireframe-preview");
    expect(wireframe).toHaveAttribute("data-preview-box-width", "narrow");

    // Reset Changes restores the saved preset before saving
    fireEvent.click(screen.getByRole("button", { name: /reset changes/i }));
    expect(wireframe).toHaveAttribute("data-preview-preset", "minimal");
    expect(wireframe).toHaveAttribute("data-preview-box-width", "standard");

    // Apply edits again and persist via Save Custom Layout
    fireEvent.click(
      within(
        screen.getByRole("group", { name: /race track position/i }),
      ).getByRole("button", { name: /^right$/i }),
    );
    fireEvent.click(
      within(
        screen.getByRole("group", { name: /typing box width/i }),
      ).getByRole("button", { name: /narrow/i }),
    );
    fireEvent.click(
      within(
        screen.getByRole("group", { name: /hud density/i }),
      ).getByRole("button", { name: /detailed/i }),
    );

    fireEvent.click(
      screen.getByRole("button", { name: /save custom layout/i }),
    );

    await waitFor(() => {
      expect(putPayloads).toHaveLength(1);
    });

    expect(putPayloads[0]).toEqual({
      activeLayout: {
        ...BUILT_IN_LAYOUT_PRESETS.minimal,
        presetId: "custom",
        raceTrackPosition: "right",
        typingBoxWidth: "narrow",
        hudDensity: "detailed",
      },
    });

    const statusNotice = await screen.findByTestId("custom-layout-save-status");
    expect(statusNotice).toHaveAttribute("role", "status");
    expect(statusNotice).toHaveTextContent(/custom layout saved/i);

    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.layout) ?? "{}")).toEqual(
      {
        ...BUILT_IN_LAYOUT_PRESETS.minimal,
        presetId: "custom",
        raceTrackPosition: "right",
        typingBoxWidth: "narrow",
        hudDensity: "detailed",
      },
    );
    expect(
      screen.queryByRole("button", { name: /reset changes/i }),
    ).not.toBeInTheDocument();
  });

  it("unlocks all 5 modular controls with Admin badge and persists custom layouts for Admin users even when plan is free", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-admin-layout",
        email: "owner@example.com",
        displayName: "Patricio",
        image: null,
        plan: "free",
        role: "admin",
      },
      isPending: false,
    });

    const putPayloads: Record<string, unknown>[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const method = init?.method ?? "GET";

      if (url === "/api/preferences" && method === "GET") {
        return new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: BUILT_IN_LAYOUT_PRESETS.minimal,
            displayName: "Patricio",
            plan: "free",
            role: "admin",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url === "/api/preferences" && method === "PUT") {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<
          string,
          unknown
        >;
        putPayloads.push(parsed);
        return new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: parsed.activeLayout ?? BUILT_IN_LAYOUT_PRESETS.minimal,
            displayName: "Patricio",
            plan: "free",
            role: "admin",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    renderSettingsShell();

    expect(screen.getByText(/admin · full access/i)).toBeInTheDocument();
    expect(screen.getByText(/admin controls unlocked/i)).toBeInTheDocument();

    for (const label of [
      /race track position/i,
      /typing box width/i,
      /sparkline position/i,
      /rival display/i,
      /hud density/i,
    ]) {
      const group = screen.getByRole("group", { name: label });
      for (const button of within(group).getAllByRole("button")) {
        expect(button).toBeEnabled();
      }
    }

    const wideBtn = within(
      screen.getByRole("group", { name: /typing box width/i }),
    ).getByRole("button", { name: /wide/i });
    expect(wideBtn).toBeEnabled();

    fireEvent.click(wideBtn);
    fireEvent.click(
      screen.getByRole("button", { name: /save custom layout/i }),
    );

    await waitFor(() => {
      expect(putPayloads).toHaveLength(1);
    });
    expect(putPayloads[0]).toEqual({
      activeLayout: {
        ...BUILT_IN_LAYOUT_PRESETS.minimal,
        presetId: "custom",
        typingBoxWidth: "wide",
      },
    });
  });

  it("disables built-in preset buttons while saving custom layout and preserves draft with error alert when save fails", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-pro-save-error",
        email: "pro-save-err@example.com",
        displayName: "ProSaveErr",
        image: null,
        plan: "pro",
        role: "user",
      },
      isPending: false,
    });

    let resolvePut!: (res: Response) => void;
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const method = init?.method ?? "GET";

      if (url === "/api/preferences" && method === "GET") {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              visualSettings: DEFAULT_VISUAL_SETTINGS,
              activeLayout: BUILT_IN_LAYOUT_PRESETS.minimal,
              displayName: "ProSaveErr",
              plan: "pro",
              role: "user",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }

      if (url === "/api/preferences" && method === "PUT") {
        return new Promise<Response>((resolve) => {
          resolvePut = resolve;
        });
      }

      return Promise.reject(new Error(`Unexpected fetch: ${method} ${url}`));
    });

    renderSettingsShell();

    await waitFor(() => {
      expect(
        within(
          screen.getByRole("group", { name: /typing box width/i }),
        ).getByRole("button", { name: /narrow/i }),
      ).toBeEnabled();
    });

    fireEvent.click(
      within(
        screen.getByRole("group", { name: /typing box width/i }),
      ).getByRole("button", { name: /narrow/i }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: /save custom layout/i }),
    );

    const presetGroup = screen.getByRole("group", { name: /built-in presets/i });
    const minimalBtn = within(presetGroup).getByRole("button", {
      name: /minimal/i,
    });
    const arenaBtn = within(presetGroup).getByRole("button", {
      name: /arena/i,
    });
    expect(minimalBtn).toBeDisabled();
    expect(arenaBtn).toBeDisabled();
    expect(screen.getByRole("button", { name: /saving/i })).toBeDisabled();
    const controlGroups = [
      /race track position/i,
      /typing box width/i,
      /sparkline position/i,
      /rival display/i,
      /hud density/i,
    ];
    for (const label of controlGroups) {
      const group = screen.getByRole("group", { name: label });
      for (const button of within(group).getAllByRole("button")) {
        expect(button).toBeDisabled();
      }
    }

    await waitFor(() => {
      expect(typeof resolvePut).toBe("function");
    });

    // Failing PUT re-enables buttons, displays error alert, and preserves draft & localStorage
    resolvePut(
      new Response(JSON.stringify({ error: "Database unavailable" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const statusNotice = await screen.findByTestId("custom-layout-save-status");
    expect(statusNotice).toHaveAttribute("role", "alert");
    expect(statusNotice).toHaveTextContent("Database unavailable");

    expect(minimalBtn).toBeEnabled();
    expect(arenaBtn).toBeEnabled();
    for (const label of controlGroups) {
      const group = screen.getByRole("group", { name: label });
      for (const button of within(group).getAllByRole("button")) {
        expect(button).toBeEnabled();
      }
    }
    expect(
      screen.getByRole("button", { name: /reset changes/i }),
    ).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.layout) ?? "{}")).toEqual(
      BUILT_IN_LAYOUT_PRESETS.minimal,
    );
  });

  it("persists theme-independent duck finish, accessory, and race trail across page theme switches", () => {
    renderSettingsShell();

    const finishGroup = screen.getByRole("group", { name: /duck finish/i });
    fireEvent.click(
      within(finishGroup).getByRole("button", { name: /classic gold/i }),
    );

    const accessoryGroup = screen.getByRole("group", { name: /duck accessory/i });
    fireEvent.click(
      within(accessoryGroup).getByRole("button", { name: /crown/i }),
    );

    const trailGroup = screen.getByRole("group", { name: /race trail/i });
    fireEvent.click(
      within(trailGroup).getByRole("button", { name: /sparks/i }),
    );

    // Switch page theme to Paper Light and verify duck stays Classic Gold + Crown
    const themeGroup = screen.getByRole("group", { name: /theme/i });
    fireEvent.click(within(themeGroup).getByRole("button", { name: /paper/i }));
    expect(document.documentElement.dataset.theme).toBe("paper");

    const customizer = screen.getByTestId("duck-customizer-panel");
    const previewDuck = within(customizer).getByTestId("duck-avatar");
    expect(previewDuck).toHaveAttribute("data-duck-finish", "classic-gold");
    expect(previewDuck).toHaveAttribute("data-duck-accessory", "crown");

    const storedVisual = JSON.parse(
      localStorage.getItem(STORAGE_KEYS.visual) ?? "{}",
    );
    expect(storedVisual.theme).toBe("paper");
    expect(storedVisual.duck).toEqual({
      finish: "classic-gold",
      accessory: "crown",
      trail: "sparks",
    });

    // Cyber Duck requires 150 WPM ranked PB and must be disabled for guests/unqualified users
    const cyberBtn = within(finishGroup).getByRole("button", {
      name: /cyber duck/i,
    });
    expect(cyberBtn).toBeDisabled();
    expect(cyberBtn).toHaveTextContent(/150 wpm/i);
    fireEvent.click(cyberBtn);
    expect(previewDuck).toHaveAttribute("data-duck-finish", "classic-gold");
  });
});
