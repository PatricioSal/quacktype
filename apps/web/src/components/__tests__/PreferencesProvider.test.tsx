import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BUILT_IN_LAYOUT_PRESETS,
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_VISUAL_SETTINGS,
} from "@typing-game/shared";
import * as authClientModule from "../../lib/auth-client";
import { PreferencesProvider, usePreferences } from "../PreferencesProvider";
import { STORAGE_KEYS } from "../../lib/storage";

function Harness() {
  const prefs = usePreferences();

  return (
    <div>
      <span data-testid="plan">{prefs.plan}</span>
      <span data-testid="role">{prefs.role}</span>
      <span data-testid="can-customize">{String(prefs.canCustomizeLayout)}</span>
      <span data-testid="theme">{prefs.visual.theme}</span>
      <span data-testid="font">{prefs.visual.fontFamily}</span>
      <span data-testid="size">{prefs.visual.fontSize}</span>
      <span data-testid="guest-name">{prefs.guest.displayName}</span>
      <span data-testid="active-width">{prefs.activeLayout.typingBoxWidth}</span>
      <span data-testid="active-preset">{prefs.activeLayout.presetId}</span>

      <button
        type="button"
        onClick={() =>
          prefs.updateVisual({ theme: "nord", fontFamily: "fira-code", fontSize: "lg" })
        }
      >
        Set Nord
      </button>
      <button type="button" onClick={() => prefs.selectFreePreset("arena")}>
        Select Arena
      </button>
      <button type="button" onClick={() => prefs.updateGuestName("TypeMaster")}>
        Rename Guest
      </button>
      <button
        type="button"
        onClick={() => {
          void prefs
            .saveCustomLayout({
              ...BUILT_IN_LAYOUT_PRESETS.minimal,
              presetId: "custom",
              typingBoxWidth: "narrow",
            })
            .then((res) => {
              const el = document.getElementById("save-custom-result");
              if (el) {
                el.textContent = JSON.stringify(res);
              }
            });
        }}
      >
        Save Custom
      </button>
      <span id="save-custom-result" data-testid="save-custom-result" />
    </div>
  );
}

describe("PreferencesProvider", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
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
    expect(screen.getByTestId("role")).toHaveTextContent("user");
    expect(screen.getByTestId("can-customize")).toHaveTextContent("false");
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

  it("sanitizes tampered localStorage custom layouts back to default free preset for guests/free users", () => {
    localStorage.setItem(
      STORAGE_KEYS.layout,
      JSON.stringify({
        ...BUILT_IN_LAYOUT_PRESETS.minimal,
        presetId: "custom",
        typingBoxWidth: "narrow",
        raceTrackPosition: "right",
      }),
    );

    render(
      <PreferencesProvider>
        <Harness />
      </PreferencesProvider>,
    );

    expect(screen.getByTestId("can-customize")).toHaveTextContent("false");
    expect(screen.getByTestId("active-preset")).toHaveTextContent(
      DEFAULT_LAYOUT_CONFIG.presetId,
    );
    expect(screen.getByTestId("active-width")).toHaveTextContent(
      DEFAULT_LAYOUT_CONFIG.typingBoxWidth,
    );
  });

  it("clamps smuggled custom fields under a built-in presetId in localStorage back to default free preset", () => {
    localStorage.setItem(
      STORAGE_KEYS.layout,
      JSON.stringify({
        ...BUILT_IN_LAYOUT_PRESETS.minimal,
        presetId: "minimal",
        typingBoxWidth: "narrow",
      }),
    );

    render(
      <PreferencesProvider>
        <Harness />
      </PreferencesProvider>,
    );

    expect(screen.getByTestId("active-preset")).toHaveTextContent("minimal");
    expect(screen.getByTestId("active-width")).toHaveTextContent("standard");
  });

  it("blocks saveCustomLayout for guests and signed-in free users without calling PUT /api/preferences", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const { unmount } = render(
      <PreferencesProvider>
        <Harness />
      </PreferencesProvider>,
    );

    act(() => {
      screen.getByRole("button", { name: "Save Custom" }).click();
    });

    await waitFor(() => {
      expect(screen.getByTestId("save-custom-result")).toHaveTextContent(
        /"ok":false/,
      );
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    unmount();

    // Signed-in free user: GET /api/preferences is allowed, PUT must NOT be called
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-free-guard",
        email: "free@example.com",
        displayName: "FreeGuard",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    const putCalls: string[] = [];
    fetchSpy.mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      if (url === "/api/preferences" && method === "GET") {
        return new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: DEFAULT_LAYOUT_CONFIG,
            displayName: "FreeGuard",
            plan: "free",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      putCalls.push(`${method} ${url}`);
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    render(
      <PreferencesProvider>
        <Harness />
      </PreferencesProvider>,
    );

    act(() => {
      screen.getByRole("button", { name: "Save Custom" }).click();
    });

    await waitFor(() => {
      expect(screen.getByTestId("save-custom-result")).toHaveTextContent(
        /Pro membership required/i,
      );
    });
    expect(putCalls).toEqual([]);
  });

  it("downgrades stale admin session to server-authoritative role even if a local visual mutation occurs before GET resolves", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-stale-admin",
        email: "demoted@example.com",
        displayName: "Demoted",
        image: null,
        plan: "free",
        role: "admin",
      },
      isPending: false,
    });

    let resolveGet!: (res: Response) => void;
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      if (url === "/api/preferences" && method === "GET") {
        return new Promise<Response>((resolve) => {
          resolveGet = resolve;
        });
      }
      if (url === "/api/preferences" && method === "PUT") {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              visualSettings: DEFAULT_VISUAL_SETTINGS,
              activeLayout: DEFAULT_LAYOUT_CONFIG,
              displayName: "Demoted",
              plan: "free",
              role: "user",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${method} ${url}`));
    });

    render(
      <PreferencesProvider>
        <Harness />
      </PreferencesProvider>,
    );

    // Local visual change bumps mutationVersionRef before GET /api/preferences resolves
    act(() => {
      screen.getByRole("button", { name: "Set Nord" }).click();
    });

    await act(async () => {
      resolveGet(
        new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: DEFAULT_LAYOUT_CONFIG,
            displayName: "Demoted",
            plan: "free",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    });

    await waitFor(() => {
      expect(screen.getByTestId("role")).toHaveTextContent("user");
      expect(screen.getByTestId("can-customize")).toHaveTextContent("false");
    });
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

    expect(screen.getByTestId("active-preset")).toHaveTextContent("arena");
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
    expect(screen.getByTestId("active-preset")).toHaveTextContent("arena");

    act(() => {
      screen.getByRole("button", { name: "Rename Guest" }).click();
    });
    expect(screen.getByTestId("guest-name")).toHaveTextContent("TypeMaster");
  });

  it("makes ZERO fetch calls for guest users across mount and all preference updates", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(
      <PreferencesProvider>
        <Harness />
      </PreferencesProvider>,
    );

    act(() => {
      screen.getByRole("button", { name: "Set Nord" }).click();
      screen.getByRole("button", { name: "Select Arena" }).click();
      screen.getByRole("button", { name: "Rename Guest" }).click();
    });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("exposes dynamic plan/role, hydrates from GET /api/preferences, and syncs mutations to PUT /api/preferences when signed in", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-pro-1",
        email: "pro@example.com",
        displayName: "ProUser",
        image: null,
        plan: "pro",
        role: "user",
      },
      isPending: false,
    });

    const putPayloads: Record<string, unknown>[] = [];
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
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
              visualSettings: {
                ...DEFAULT_VISUAL_SETTINGS,
                theme: "terminal",
              },
              activeLayout: BUILT_IN_LAYOUT_PRESETS.arena,
              displayName: "ServerPro",
              plan: "pro",
              role: "user",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }

        if (url === "/api/preferences" && method === "PUT") {
          putPayloads.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
          return new Response(
            JSON.stringify({
              visualSettings: DEFAULT_VISUAL_SETTINGS,
              activeLayout: DEFAULT_LAYOUT_CONFIG,
              displayName: "ServerPro",
              plan: "pro",
              role: "user",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }

        throw new Error(`Unexpected fetch: ${method} ${url}`);
      });

    render(
      <PreferencesProvider>
        <Harness />
      </PreferencesProvider>,
    );

    expect(screen.getByTestId("plan")).toHaveTextContent("pro");
    expect(screen.getByTestId("can-customize")).toHaveTextContent("true");

    await waitFor(() => {
      expect(screen.getByTestId("theme")).toHaveTextContent("terminal");
      expect(screen.getByTestId("active-preset")).toHaveTextContent("arena");
      expect(screen.getByTestId("guest-name")).toHaveTextContent("ServerPro");
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/preferences",
      expect.objectContaining({ method: "GET" }),
    );

    act(() => {
      screen.getByRole("button", { name: "Set Nord" }).click();
    });
    await waitFor(() => {
      expect(putPayloads).toHaveLength(1);
    });

    act(() => {
      screen.getByRole("button", { name: "Select Arena" }).click();
    });
    await waitFor(() => {
      expect(putPayloads).toHaveLength(2);
    });

    act(() => {
      screen.getByRole("button", { name: "Rename Guest" }).click();
    });
    await waitFor(() => {
      expect(putPayloads).toHaveLength(3);
    });

    expect(putPayloads[0]).toEqual({
      visualSettings: expect.objectContaining({
        theme: "nord",
        fontFamily: "fira-code",
        fontSize: "lg",
      }),
    });
    expect(putPayloads[1]).toEqual({
      activeLayout: BUILT_IN_LAYOUT_PRESETS.arena,
    });
    expect(putPayloads[2]).toEqual({
      displayName: "TypeMaster",
    });

    // Visual settings sync to localStorage, while guest localStorage identity is never overwritten with account displayName
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.visual) ?? "{}").theme).toBe("nord");
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.guest) ?? "{}").displayName).not.toBe("TypeMaster");
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.guest) ?? "{}").displayName).not.toBe("ServerPro");
    expect(screen.getByTestId("guest-name")).toHaveTextContent("TypeMaster");
  });

  it("reverts to a Guest-XXXX placeholder name on sign-out instead of leaking the signed-in user's display name", async () => {
    const useAuthSessionSpy = vi.spyOn(authClientModule, "useAuthSession");
    useAuthSessionSpy.mockReturnValue({
      user: {
        id: "user-patricio",
        email: "patricio@example.com",
        displayName: "Patricio Lopez",
        image: null,
        plan: "free",
        role: "admin",
      },
      isPending: false,
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      if (url === "/api/preferences" && method === "GET") {
        return new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: DEFAULT_LAYOUT_CONFIG,
            displayName: "Patricio Lopez",
            plan: "free",
            role: "admin",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    const { rerender } = render(
      <PreferencesProvider>
        <Harness />
      </PreferencesProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("guest-name")).toHaveTextContent(
        "Patricio Lopez",
      );
    });

    // Simulate signing out
    useAuthSessionSpy.mockReturnValue({ user: null, isPending: false });
    rerender(
      <PreferencesProvider>
        <Harness />
      </PreferencesProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("guest-name").textContent).toMatch(
        /^Guest-[0-9A-Z]{4}$/,
      );
    });
    expect(screen.getByTestId("guest-name")).not.toHaveTextContent(
      "Patricio Lopez",
    );
  });

  it("grants full layout customization access to Admin users even when plan is free", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-admin-1",
        email: "owner@example.com",
        displayName: "Owner",
        image: null,
        plan: "free",
        role: "admin",
      },
      isPending: false,
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      if (url === "/api/preferences" && method === "GET") {
        return new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: {
              ...BUILT_IN_LAYOUT_PRESETS.minimal,
              presetId: "custom",
              typingBoxWidth: "narrow",
            },
            displayName: "Owner",
            plan: "free",
            role: "admin",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    render(
      <PreferencesProvider>
        <Harness />
      </PreferencesProvider>,
    );

    expect(screen.getByTestId("role")).toHaveTextContent("admin");
    expect(screen.getByTestId("can-customize")).toHaveTextContent("true");

    await waitFor(() => {
      expect(screen.getByTestId("active-preset")).toHaveTextContent("custom");
      expect(screen.getByTestId("active-width")).toHaveTextContent("narrow");
    });
  });

  it("falls back safely to localStorage when GET /api/preferences fails for a signed-in user", async () => {
    localStorage.setItem(
      STORAGE_KEYS.visual,
      JSON.stringify({ ...DEFAULT_VISUAL_SETTINGS, theme: "paper" }),
    );

    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-offline",
        email: "offline@example.com",
        displayName: "OfflineUser",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Network down"));

    render(
      <PreferencesProvider>
        <Harness />
      </PreferencesProvider>,
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/preferences",
        expect.objectContaining({ method: "GET" }),
      );
    });

    expect(screen.getByTestId("theme")).toHaveTextContent("paper");
    expect(screen.getByTestId("plan")).toHaveTextContent("free");
    expect(screen.getByTestId("can-customize")).toHaveTextContent("false");
  });

  it("rapid toggles send at most 2 PUTs and the last one contains the final state", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-rapid-toggles",
        email: "rapid@example.com",
        displayName: "RapidUser",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    const putPayloads: Record<string, unknown>[] = [];
    const resolvePuts: Array<(res: Response) => void> = [];
    let inFlightPuts = 0;
    let maxInFlightPuts = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url === "/api/preferences" && method === "GET") {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              visualSettings: DEFAULT_VISUAL_SETTINGS,
              activeLayout: DEFAULT_LAYOUT_CONFIG,
              displayName: "RapidUser",
              plan: "free",
              role: "user",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }

      if (url === "/api/preferences" && method === "PUT") {
        inFlightPuts += 1;
        maxInFlightPuts = Math.max(maxInFlightPuts, inFlightPuts);
        putPayloads.push(
          JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
        );
        return new Promise<Response>((resolve) => {
          resolvePuts.push((res) => {
            inFlightPuts -= 1;
            resolve(res);
          });
        });
      }

      return Promise.reject(new Error(`Unexpected fetch: ${method} ${url}`));
    });

    function RapidToggleHarness() {
      const { updateVisual } = usePreferences();
      return (
        <button
          type="button"
          onClick={() => {
            updateVisual({ theme: "nord" });
            updateVisual({ fontFamily: "fira-code" });
            updateVisual({ fontSize: "lg" });
            updateVisual({ soundEnabled: true, smoothCaret: false });
          }}
        >
          Trigger Rapid Toggles
        </button>
      );
    }

    render(
      <PreferencesProvider>
        <RapidToggleHarness />
      </PreferencesProvider>,
    );

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledWith(
        "/api/preferences",
        expect.objectContaining({ method: "GET" }),
      );
    });

    act(() => {
      screen.getByRole("button", { name: "Trigger Rapid Toggles" }).click();
    });

    // Only the first PUT should be in flight; the remaining rapid toggles collapse into 1 queued snapshot.
    expect(putPayloads).toHaveLength(1);
    expect(maxInFlightPuts).toBe(1);

    await act(async () => {
      resolvePuts[0]?.(
        new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: DEFAULT_LAYOUT_CONFIG,
            displayName: "RapidUser",
            plan: "free",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    });

    await waitFor(() => {
      expect(putPayloads).toHaveLength(2);
    });

    await act(async () => {
      resolvePuts[1]?.(
        new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: DEFAULT_LAYOUT_CONFIG,
            displayName: "RapidUser",
            plan: "free",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    });

    expect(putPayloads.length).toBeLessThanOrEqual(2);
    expect(maxInFlightPuts).toBe(1);
    expect(putPayloads[putPayloads.length - 1]).toEqual({
      visualSettings: expect.objectContaining({
        theme: "nord",
        fontFamily: "fira-code",
        fontSize: "lg",
        soundEnabled: true,
        smoothCaret: false,
      }),
    });
  });

  it("preserves layout state and localStorage when saveCustomLayout returns !response.ok or rejects", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-pro-err",
        email: "pro-err@example.com",
        displayName: "ProErr",
        image: null,
        plan: "pro",
        role: "user",
      },
      isPending: false,
    });

    let putAttempt = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url === "/api/preferences" && method === "GET") {
        return new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: BUILT_IN_LAYOUT_PRESETS.minimal,
            displayName: "ProErr",
            plan: "pro",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url === "/api/preferences" && method === "PUT") {
        putAttempt += 1;
        if (putAttempt === 1) {
          return new Response(
            JSON.stringify({ error: "Validation failed on server" }),
            { status: 400, headers: { "Content-Type": "application/json" } },
          );
        }
        throw new Error("Network failure");
      }

      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    render(
      <PreferencesProvider>
        <Harness />
      </PreferencesProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-preset")).toHaveTextContent("minimal");
    });

    // 1. Server returns !response.ok (400 JSON error)
    act(() => {
      screen.getByRole("button", { name: "Save Custom" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("save-custom-result")).toHaveTextContent(
        /"ok":false.*"Validation failed on server"/,
      );
    });
    expect(screen.getByTestId("active-preset")).toHaveTextContent("minimal");
    expect(screen.getByTestId("active-width")).toHaveTextContent("standard");
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.layout) ?? "{}")).toEqual(
      BUILT_IN_LAYOUT_PRESETS.minimal,
    );

    // 2. Network error rejects fetch cleanly
    act(() => {
      screen.getByRole("button", { name: "Save Custom" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("save-custom-result")).toHaveTextContent(
        /"ok":false.*"Could not save custom layout."/,
      );
    });
    expect(screen.getByTestId("active-preset")).toHaveTextContent("minimal");
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.layout) ?? "{}")).toEqual(
      BUILT_IN_LAYOUT_PRESETS.minimal,
    );
  });

  it("keeps UI, localStorage, and final server PUT aligned on newer preset when selectFreePreset overlaps slow saveCustomLayout, and serializes concurrent saves", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-pro-race",
        email: "pro-race@example.com",
        displayName: "ProRace",
        image: null,
        plan: "pro",
        role: "user",
      },
      isPending: false,
    });

    const putPayloads: Record<string, unknown>[] = [];
    const resolvePuts: Array<(res: Response) => void> = [];
    let inFlightPuts = 0;
    let maxInFlightPuts = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url === "/api/preferences" && method === "GET") {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              visualSettings: DEFAULT_VISUAL_SETTINGS,
              activeLayout: BUILT_IN_LAYOUT_PRESETS.minimal,
              displayName: "ProRace",
              plan: "pro",
              role: "user",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }

      if (url === "/api/preferences" && method === "PUT") {
        inFlightPuts += 1;
        maxInFlightPuts = Math.max(maxInFlightPuts, inFlightPuts);
        putPayloads.push(
          JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
        );
        return new Promise<Response>((resolve) => {
          resolvePuts.push((res) => {
            inFlightPuts -= 1;
            resolve(res);
          });
        });
      }

      return Promise.reject(new Error(`Unexpected fetch: ${method} ${url}`));
    });

    let ctxRef!: ReturnType<typeof usePreferences>;
    function RaceHarness() {
      const prefs = usePreferences();
      ctxRef = prefs;
      return <Harness />;
    }

    render(
      <PreferencesProvider>
        <RaceHarness />
      </PreferencesProvider>,
    );

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledWith(
        "/api/preferences",
        expect.objectContaining({ method: "GET" }),
      );
    });

    // Start slow saveCustomLayout, then immediately selectFreePreset("arena") while PUT #1 is in flight
    let savePromise!: Promise<{ ok: boolean; error?: string }>;
    act(() => {
      savePromise = ctxRef.saveCustomLayout({
        ...BUILT_IN_LAYOUT_PRESETS.minimal,
        presetId: "custom",
        typingBoxWidth: "narrow",
      });
    });
    expect(putPayloads).toHaveLength(1);
    expect(maxInFlightPuts).toBe(1);

    act(() => {
      ctxRef.selectFreePreset("arena");
    });

    expect(screen.getByTestId("active-preset")).toHaveTextContent("arena");
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.layout) ?? "{}")).toEqual(
      BUILT_IN_LAYOUT_PRESETS.arena,
    );

    // Resolve slow custom-layout PUT -> must NOT clobber "arena" in UI or localStorage, and must send "arena" PUT next
    await act(async () => {
      resolvePuts[0]?.(
        new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: putPayloads[0]?.activeLayout,
            displayName: "ProRace",
            plan: "pro",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      await savePromise;
    });

    expect(screen.getByTestId("active-preset")).toHaveTextContent("arena");
    expect(screen.getByTestId("active-width")).toHaveTextContent(
      BUILT_IN_LAYOUT_PRESETS.arena.typingBoxWidth,
    );
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.layout) ?? "{}")).toEqual(
      BUILT_IN_LAYOUT_PRESETS.arena,
    );

    await waitFor(() => {
      expect(putPayloads).toHaveLength(2);
    });
    await act(async () => {
      resolvePuts[1]?.(
        new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: BUILT_IN_LAYOUT_PRESETS.arena,
            displayName: "ProRace",
            plan: "pro",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    });

    expect(putPayloads[1]).toEqual({
      activeLayout: BUILT_IN_LAYOUT_PRESETS.arena,
    });
    expect(maxInFlightPuts).toBe(1);

    // Rapid back-to-back saveCustomLayout calls also serialize strictly one PUT at a time
    let firstConcurrent!: Promise<{ ok: boolean; error?: string }>;
    let secondConcurrent!: Promise<{ ok: boolean; error?: string }>;
    act(() => {
      firstConcurrent = ctxRef.saveCustomLayout({
        ...BUILT_IN_LAYOUT_PRESETS.minimal,
        presetId: "custom",
        typingBoxWidth: "narrow",
      });
      secondConcurrent = ctxRef.saveCustomLayout({
        ...BUILT_IN_LAYOUT_PRESETS.minimal,
        presetId: "custom",
        typingBoxWidth: "wide",
      });
    });

    await waitFor(() => {
      expect(putPayloads).toHaveLength(3);
    });
    expect(maxInFlightPuts).toBe(1);

    await act(async () => {
      resolvePuts[2]?.(
        new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: putPayloads[2]?.activeLayout,
            displayName: "ProRace",
            plan: "pro",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      await firstConcurrent;
    });

    await waitFor(() => {
      expect(putPayloads).toHaveLength(4);
    });
    expect(maxInFlightPuts).toBe(1);

    await act(async () => {
      resolvePuts[3]?.(
        new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: putPayloads[3]?.activeLayout,
            displayName: "ProRace",
            plan: "pro",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      await secondConcurrent;
    });

    expect(screen.getByTestId("active-width")).toHaveTextContent("wide");
  });

  it("defers queued selectFreePreset('minimal') until all chained saveCustomLayout calls finish so 'minimal' wins last in state and PUT order", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-pro-chained",
        email: "pro-chained@example.com",
        displayName: "ProChained",
        image: null,
        plan: "pro",
        role: "user",
      },
      isPending: false,
    });

    const putPayloads: Record<string, unknown>[] = [];
    const resolvePuts: Array<(res: Response) => void> = [];
    let inFlightPuts = 0;
    let maxInFlightPuts = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url === "/api/preferences" && method === "GET") {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              visualSettings: DEFAULT_VISUAL_SETTINGS,
              activeLayout: BUILT_IN_LAYOUT_PRESETS.arena,
              displayName: "ProChained",
              plan: "pro",
              role: "user",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }

      if (url === "/api/preferences" && method === "PUT") {
        inFlightPuts += 1;
        maxInFlightPuts = Math.max(maxInFlightPuts, inFlightPuts);
        putPayloads.push(
          JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
        );
        return new Promise<Response>((resolve) => {
          resolvePuts.push((res) => {
            inFlightPuts -= 1;
            resolve(res);
          });
        });
      }

      return Promise.reject(new Error(`Unexpected fetch: ${method} ${url}`));
    });

    let ctxRef!: ReturnType<typeof usePreferences>;
    function ChainedHarness() {
      const prefs = usePreferences();
      ctxRef = prefs;
      return <Harness />;
    }

    render(
      <PreferencesProvider>
        <ChainedHarness />
      </PreferencesProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-preset")).toHaveTextContent("arena");
    });

    const layoutA = {
      ...BUILT_IN_LAYOUT_PRESETS.minimal,
      presetId: "custom" as const,
      typingBoxWidth: "narrow" as const,
    };
    const layoutB = {
      ...BUILT_IN_LAYOUT_PRESETS.minimal,
      presetId: "custom" as const,
      typingBoxWidth: "wide" as const,
    };

    let saveA!: Promise<{ ok: boolean; error?: string }>;
    let saveB!: Promise<{ ok: boolean; error?: string }>;
    act(() => {
      saveA = ctxRef.saveCustomLayout(layoutA);
      saveB = ctxRef.saveCustomLayout(layoutB);
      ctxRef.selectFreePreset("minimal");
    });

    expect(putPayloads).toHaveLength(1);
    expect(putPayloads[0]).toEqual({ activeLayout: layoutA });
    expect(screen.getByTestId("active-preset")).toHaveTextContent("minimal");
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.layout) ?? "{}")).toEqual(
      BUILT_IN_LAYOUT_PRESETS.minimal,
    );

    // Resolving saveA must advance to saveB (NOT drain selectFreePreset("minimal") early!)
    await act(async () => {
      resolvePuts[0]?.(
        new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: layoutA,
            displayName: "ProChained",
            plan: "pro",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      await saveA;
    });

    await waitFor(() => {
      expect(putPayloads).toHaveLength(2);
    });
    expect(putPayloads[1]).toEqual({ activeLayout: layoutB });
    expect(screen.getByTestId("active-preset")).toHaveTextContent("minimal");

    // Resolving saveB must preserve "minimal" in client state/localStorage and drain minimal last
    await act(async () => {
      resolvePuts[1]?.(
        new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: layoutB,
            displayName: "ProChained",
            plan: "pro",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      await saveB;
    });

    await waitFor(() => {
      expect(putPayloads).toHaveLength(3);
    });
    expect(putPayloads[2]).toEqual({
      activeLayout: BUILT_IN_LAYOUT_PRESETS.minimal,
    });

    await act(async () => {
      resolvePuts[2]?.(
        new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: BUILT_IN_LAYOUT_PRESETS.minimal,
            displayName: "ProChained",
            plan: "pro",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    });

    expect(maxInFlightPuts).toBe(1);
    expect(putPayloads).toEqual([
      { activeLayout: layoutA },
      { activeLayout: layoutB },
      { activeLayout: BUILT_IN_LAYOUT_PRESETS.minimal },
    ]);
    expect(screen.getByTestId("active-preset")).toHaveTextContent("minimal");
    expect(screen.getByTestId("active-width")).toHaveTextContent(
      BUILT_IN_LAYOUT_PRESETS.minimal.typingBoxWidth,
    );
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.layout) ?? "{}")).toEqual(
      BUILT_IN_LAYOUT_PRESETS.minimal,
    );
  });
});
