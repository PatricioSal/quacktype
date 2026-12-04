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
  LayoutConfigSchema,
  VisualSettingsSchema,
  type GuestIdentity,
  type LayoutConfig,
  type Plan,
  type VisualSettings,
} from "@typing-game/shared";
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
  plan: Plan;
}

const SSR_SAFE_GUEST: GuestIdentity = {
  guestId: "00000000-0000-4000-8000-000000000000",
  displayName: "Guest",
};

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

/**
 * Provides hydration-safe persisted visual, layout, and guest identity preferences.
 */
export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [guest, setGuest] = useState<GuestIdentity>(SSR_SAFE_GUEST);
  const [visual, setVisual] = useState<VisualSettings>(DEFAULT_VISUAL_SETTINGS);
  const [layout, setLayout] = useState<LayoutConfig>(DEFAULT_LAYOUT_CONFIG);
  const [previewLayout, setPreviewLayout] = useState<LayoutConfig | null>(null);

  const visualRef = useRef<VisualSettings>(visual);
  const layoutRef = useRef<LayoutConfig>(layout);
  const previewLayoutRef = useRef<LayoutConfig | null>(previewLayout);

  const plan: Plan = "free";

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
    if (typeof document === "undefined") {
      return;
    }
    const root = document.documentElement;
    root.dataset.theme = visual.theme;
    root.dataset.font = visual.fontFamily;
    root.dataset.size = visual.fontSize;
  }, [visual.theme, visual.fontFamily, visual.fontSize]);

  const updateGuestName = useCallback((name: string): GuestIdentity => {
    const updated = saveGuestDisplayName(name);
    setGuest(updated);
    return updated;
  }, []);

  const updateVisual = useCallback((patch: Partial<VisualSettings>) => {
    const next = VisualSettingsSchema.parse({
      ...visualRef.current,
      ...patch,
    });
    visualRef.current = next;
    setVisual(next);
    saveVisualSettings(next);
  }, []);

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

  const selectFreePreset = useCallback((presetId: "minimal" | "arena") => {
    const preset = { ...BUILT_IN_LAYOUT_PRESETS[presetId] };
    layoutRef.current = preset;
    previewLayoutRef.current = null;
    setLayout(preset);
    setPreviewLayout(null);
    saveLayoutConfig(preset);
  }, []);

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
