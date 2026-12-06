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
  hasProAccess,
  type GuestIdentity,
  type LayoutConfig,
  type Plan,
  type PreferencesUpdateRequest,
  type UserRole,
  type VisualSettings,
} from "@typing-game/shared";
import { useAuthSession } from "../lib/auth-client";
import {
  loadGuestIdentity,
  loadLayoutConfig,
  loadVisualSettings,
  resetGuestIdentity,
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
  selectFreePreset: (presetId: "minimal" | "arena") => void;
  saveCustomLayout: (
    layoutToSave: LayoutConfig,
  ) => Promise<{ ok: boolean; error?: string }>;
  plan: Plan;
  role: UserRole;
  canCustomizeLayout: boolean;
}

const SSR_SAFE_GUEST: GuestIdentity = {
  guestId: "00000000-0000-4000-8000-000000000000",
  displayName: "Guest",
};

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

function isBuiltInFreeLayout(candidate: LayoutConfig): boolean {
  if (candidate.presetId !== "minimal" && candidate.presetId !== "arena") {
    return false;
  }
  const preset = BUILT_IN_LAYOUT_PRESETS[candidate.presetId];
  return (
    candidate.raceTrackPosition === preset.raceTrackPosition &&
    candidate.typingBoxWidth === preset.typingBoxWidth &&
    candidate.sparklinePosition === preset.sparklinePosition &&
    candidate.rivalDisplay === preset.rivalDisplay &&
    candidate.hudDensity === preset.hudDensity
  );
}

/**
 * Provides hydration-safe persisted visual, layout, and identity preferences.
 * Guests stay strictly in localStorage with zero API calls; authenticated users
 * hydrate from `/api/preferences` and sync updates in the background.
 */
export function PreferencesProvider({ children }: { children: ReactNode }) {
  const { user } = useAuthSession();
  const [guest, setGuest] = useState<GuestIdentity>(SSR_SAFE_GUEST);
  const [accountDisplayName, setAccountDisplayName] = useState<string | null>(
    null,
  );
  const [visual, setVisual] = useState<VisualSettings>(DEFAULT_VISUAL_SETTINGS);
  const [layout, setLayout] = useState<LayoutConfig>(DEFAULT_LAYOUT_CONFIG);
  const [serverPlan, setServerPlan] = useState<Plan | null>(null);
  const [serverRole, setServerRole] = useState<UserRole | null>(null);

  const guestRef = useRef<GuestIdentity>(guest);
  const visualRef = useRef<VisualSettings>(visual);
  const layoutRef = useRef<LayoutConfig>(layout);
  const userIdRef = useRef<string | null>(user?.id ?? null);
  const prevUserIdRef = useRef<string | null>(user?.id ?? null);
  const mutationVersionRef = useRef(0);

  guestRef.current = guest;
  userIdRef.current = user?.id ?? null;

  const plan: Plan = user ? (serverPlan ?? user.plan) : "free";
  const role: UserRole = user ? (serverRole ?? user.role) : "user";
  const canCustomizeLayout = hasProAccess({ plan, role });
  const canCustomizeLayoutRef = useRef<boolean>(canCustomizeLayout);
  canCustomizeLayoutRef.current = canCustomizeLayout;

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
    const prevUserId = prevUserIdRef.current;
    prevUserIdRef.current = userId;

    setServerPlan(null);
    setServerRole(null);
    setAccountDisplayName(null);

    if (!userId) {
      if (prevUserId !== null) {
        const freshGuest = resetGuestIdentity();
        guestRef.current = freshGuest;
        setGuest(freshGuest);
      }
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
        if (!parsed.success || cancelled) {
          return;
        }

        // Plan and role are strictly server-authoritative and cannot be mutated locally.
        setServerPlan(parsed.data.plan);
        setServerRole(parsed.data.role);

        if (mutationVersionRef.current !== fetchStartVersion) {
          return;
        }

        visualRef.current = parsed.data.visualSettings;
        layoutRef.current = parsed.data.activeLayout;

        setVisual(parsed.data.visualSettings);
        setLayout(parsed.data.activeLayout);

        saveVisualSettings(parsed.data.visualSettings);
        saveLayoutConfig(parsed.data.activeLayout);

        const validDisplayName = DisplayNameSchema.safeParse(
          parsed.data.displayName,
        );
        if (validDisplayName.success) {
          setAccountDisplayName(validDisplayName.data);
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
      mutationVersionRef.current += 1;
      if (userIdRef.current) {
        const displayName = DisplayNameSchema.parse(name);
        setAccountDisplayName(displayName);
        syncPreferencesToServer({ displayName });
        return {
          guestId: guestRef.current.guestId,
          displayName,
        };
      }

      const updated = saveGuestDisplayName(name);
      guestRef.current = updated;
      setGuest(updated);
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

  const selectFreePreset = useCallback(
    (presetId: "minimal" | "arena") => {
      const preset = { ...BUILT_IN_LAYOUT_PRESETS[presetId] };
      mutationVersionRef.current += 1;
      layoutRef.current = preset;
      setLayout(preset);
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

      if (
        !userIdRef.current ||
        !canCustomizeLayoutRef.current ||
        typeof fetch !== "function"
      ) {
        return {
          ok: false,
          error: "Pro membership required to save custom layouts.",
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
        setLayout(normalized);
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

  const effectiveGuest = useMemo<GuestIdentity>(
    () =>
      user
        ? {
            guestId: guest.guestId,
            displayName: accountDisplayName ?? user.displayName,
          }
        : guest,
    [user, guest, accountDisplayName],
  );

  // Guard against tampered or stale localStorage custom layouts when not entitled to Pro.
  const activeLayout =
    canCustomizeLayout || isBuiltInFreeLayout(layout)
      ? layout
      : DEFAULT_LAYOUT_CONFIG;

  const value = useMemo<PreferencesContextValue>(
    () => ({
      guest: effectiveGuest,
      updateGuestName,
      visual,
      updateVisual,
      layout: activeLayout,
      activeLayout,
      selectFreePreset,
      saveCustomLayout,
      plan,
      role,
      canCustomizeLayout,
    }),
    [
      effectiveGuest,
      updateGuestName,
      visual,
      updateVisual,
      activeLayout,
      selectFreePreset,
      saveCustomLayout,
      plan,
      role,
      canCustomizeLayout,
    ],
  );

  return (
    <PreferencesContext.Provider value={value}>
      {children}
    </PreferencesContext.Provider>
  );
}

/**
 * Returns the current user preferences, theme actions, and layout entitlement state.
 */
export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error("usePreferences must be used within a PreferencesProvider");
  }
  return ctx;
}
