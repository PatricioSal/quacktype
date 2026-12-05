"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  BUILT_IN_LAYOUT_PRESETS,
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_VISUAL_SETTINGS,
  DisplayNameSchema,
  LayoutConfigSchema,
  PreferencesResponseSchema,
  VisualSettingsSchema,
  type GuestIdentity,
  type LayoutConfig,
  type Plan,
  type PreferencesUpdateRequest,
  type VisualSettings,
} from "@typing-game/shared";
import { useAuthSession } from "../lib/auth-client";
import {
  loadGuestIdentity,
  loadLayoutConfig,
  loadVisualSettings,
  saveGuestDisplayName,
  saveLayoutConfig,
  saveVisualSettings,
} from "@/lib/storage";

export interface PreferencesContextValue {
  guest: GuestIdentity;
  updateGuestName: (name: string) => GuestIdentity;
  visual: VisualSettings;
  updateVisual: (patch: Partial<VisualSettings>) => void;
  layout: LayoutConfig;
  activeLayout: LayoutConfig;
  previewLayout: LayoutConfig | null;
  isPreviewingPro: boolean;
  startProPreview: () => void;
  updatePreviewLayout: (patch: Partial<LayoutConfig>) => void;
  cancelProPreview: () => void;
  selectFreePreset: (presetId: "minimal" | "arena") => void;
  saveCustomLayout: (
    layoutToSave: LayoutConfig,
  ) => Promise<{ ok: boolean; error?: string }>;
  plan: Plan;
}

const SSR_SAFE_GUEST: GuestIdentity = {
  guestId: "00000000-0000-4000-8000-000000000000",
  displayName: "Guest",
};

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

/**
 * Provides hydration-safe persisted visual, layout, and identity preferences.
 * Guests stay strictly in localStorage with zero API calls; authenticated users
 * hydrate from `/api/preferences` and sync updates in the background.
 */
export function PreferencesProvider({ children }: { children: ReactNode }) {
  const { user } = useAuthSession();
  const [guest, setGuest] = useState<GuestIdentity>(SSR_SAFE_GUEST);
  const [visual, setVisual] = useState<VisualSettings>(DEFAULT_VISUAL_SETTINGS);
  const [layout, setLayout] = useState<LayoutConfig>(DEFAULT_LAYOUT_CONFIG);
  const [previewLayout, setPreviewLayout] = useState<LayoutConfig | null>(null);
  const [serverPlan, setServerPlan] = useState<Plan | null>(null);

  const visualRef = useRef<VisualSettings>(visual);
  const layoutRef = useRef<LayoutConfig>(layout);
  const previewLayoutRef = useRef<LayoutConfig | null>(previewLayout);
  const userIdRef = useRef<string | null>(user?.id ?? null);
  const mutationVersionRef = useRef(0);

  userIdRef.current = user?.id ?? null;

  const plan: Plan = user ? (serverPlan ?? user.plan) : "free";

  useEffect(() => {
    const hydratedGuest = loadGuestIdentity();
    const hydratedVisual = loadVisualSettings();
    const hydratedLayout = loadLayoutConfig();

    visualRef.current = hydratedVisual;
    layoutRef.current = hydratedLayout;

    setGuest(hydratedGuest);
    setVisual(hydratedVisual);
    setLayout(hydratedLayout);
  }, []);

  useEffect(() => {
    const userId = user?.id ?? null;
    if (!userId) {
      setServerPlan(null);
      return;
    }

    if (typeof fetch !== "function") {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const fetchStartVersion = mutationVersionRef.current;

    void (async () => {
      try {
        const response = await fetch("/api/preferences", {
          method: "GET",
          signal: controller.signal,
        });
        if (!response.ok || cancelled) {
          return;
        }

        const raw: unknown = await response.json();
        const parsed = PreferencesResponseSchema.safeParse(raw);
        if (
          !parsed.success ||
          cancelled ||
          mutationVersionRef.current !== fetchStartVersion
        ) {
          return;
        }

        visualRef.current = parsed.data.visualSettings;
        layoutRef.current = parsed.data.activeLayout;

        setVisual(parsed.data.visualSettings);
        setLayout(parsed.data.activeLayout);
        setServerPlan(parsed.data.plan);

        saveVisualSettings(parsed.data.visualSettings);
        saveLayoutConfig(parsed.data.activeLayout);

        const validDisplayName = DisplayNameSchema.safeParse(
          parsed.data.displayName,
        );
        if (validDisplayName.success) {
          const updatedGuest = saveGuestDisplayName(validDisplayName.data);
          setGuest(updatedGuest);
        }
      } catch {
        // Network or parse failure falls back safely to localStorage state.
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [user?.id]);

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }
    const root = document.documentElement;
    root.dataset.theme = visual.theme;
    root.dataset.font = visual.fontFamily;
    root.dataset.size = visual.fontSize;
  }, [visual.theme, visual.fontFamily, visual.fontSize]);

  const syncPreferencesToServer = useCallback(
    (payload: PreferencesUpdateRequest) => {
      if (!userIdRef.current || typeof fetch !== "function") {
        return;
      }

      void fetch("/api/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).catch(() => {
        // Background sync fails silently; localStorage already holds the latest state.
      });
    },
    [],
  );

  const updateGuestName = useCallback(
    (name: string): GuestIdentity => {
      const updated = saveGuestDisplayName(name);
      mutationVersionRef.current += 1;
      setGuest(updated);
      syncPreferencesToServer({ displayName: updated.displayName });
      return updated;
    },
    [syncPreferencesToServer],
  );

  const updateVisual = useCallback(
    (patch: Partial<VisualSettings>) => {
      const next = VisualSettingsSchema.parse({
        ...visualRef.current,
        ...patch,
      });
      mutationVersionRef.current += 1;
      visualRef.current = next;
      setVisual(next);
      saveVisualSettings(next);
      syncPreferencesToServer({ visualSettings: next });
    },
    [syncPreferencesToServer],
  );

  const startProPreview = useCallback(() => {
    const initial = previewLayoutRef.current ?? { ...layoutRef.current };
    previewLayoutRef.current = initial;
    setPreviewLayout(initial);
  }, []);

  const updatePreviewLayout = useCallback((patch: Partial<LayoutConfig>) => {
    const base = previewLayoutRef.current ?? layoutRef.current;
    const next = LayoutConfigSchema.parse({
      ...base,
      ...patch,
      presetId: patch.presetId ?? "custom",
    });
    previewLayoutRef.current = next;
    setPreviewLayout(next);
  }, []);

  const cancelProPreview = useCallback(() => {
    previewLayoutRef.current = null;
    setPreviewLayout(null);
  }, []);

  const selectFreePreset = useCallback(
    (presetId: "minimal" | "arena") => {
      const preset = { ...BUILT_IN_LAYOUT_PRESETS[presetId] };
      mutationVersionRef.current += 1;
      layoutRef.current = preset;
      previewLayoutRef.current = null;
      setLayout(preset);
      setPreviewLayout(null);
      saveLayoutConfig(preset);
      syncPreferencesToServer({ activeLayout: preset });
    },
    [syncPreferencesToServer],
  );

  const saveCustomLayout = useCallback(
    async (
      layoutToSave: LayoutConfig,
    ): Promise<{ ok: boolean; error?: string }> => {
      const normalized = LayoutConfigSchema.parse({
        ...layoutToSave,
        presetId: "custom",
      });

      if (!userIdRef.current || typeof fetch !== "function") {
        return {
          ok: false,
          error: "Sign in with a Pro account to save custom layouts.",
        };
      }

      try {
        const response = await fetch("/api/preferences", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ activeLayout: normalized }),
        });

        if (!response.ok) {
          let message = "Could not save custom layout.";
          try {
            const errBody = (await response.json()) as { error?: unknown };
            if (typeof errBody?.error === "string" && errBody.error.trim()) {
              message = errBody.error;
            }
          } catch {
            // Fall back to default message if response body is not JSON.
          }
          return { ok: false, error: message };
        }

        mutationVersionRef.current += 1;
        layoutRef.current = normalized;
        previewLayoutRef.current = null;
        setLayout(normalized);
        setPreviewLayout(null);
        saveLayoutConfig(normalized);

        return { ok: true };
      } catch {
        return {
          ok: false,
          error: "Could not save custom layout.",
        };
      }
    },
    [],
  );

  const isPreviewingPro = previewLayout !== null;
  const activeLayout = previewLayout ?? layout;

  const value = useMemo<PreferencesContextValue>(
    () => ({
      guest,
      updateGuestName,
      visual,
      updateVisual,
      layout,
      activeLayout,
      previewLayout,
      isPreviewingPro,
      startProPreview,
      updatePreviewLayout,
      cancelProPreview,
      selectFreePreset,
      saveCustomLayout,
      plan,
    }),
    [
      guest,
      updateGuestName,
      visual,
      updateVisual,
      layout,
      activeLayout,
      previewLayout,
      isPreviewingPro,
      startProPreview,
      updatePreviewLayout,
      cancelProPreview,
      selectFreePreset,
      saveCustomLayout,
      plan,
    ],
  );

  return (
    <PreferencesContext.Provider value={value}>
      {children}
    </PreferencesContext.Provider>
  );
}

/**
 * Returns the current user preferences, theme actions, and Pro layout preview controls.
 */
export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error("usePreferences must be used within a PreferencesProvider");
  }
  return ctx;
}
