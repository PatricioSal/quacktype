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
  CUSTOM_THEME_CSS_VARS,
  DEFAULT_CUSTOM_THEME,
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_VISUAL_SETTINGS,
  DisplayNameSchema,
  LayoutConfigSchema,
  PreferencesResponseSchema,
  VisualSettingsSchema,
  deriveCustomThemeTokens,
  hasProAccess,
  matchesBuiltInPreset,
  sanitizeVisualSettingsForEntitlement,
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
  activeLayout: LayoutConfig;
  selectFreePreset: (presetId: "minimal" | "arena") => void;
  saveCustomLayout: (
    layoutToSave: LayoutConfig,
  ) => Promise<{ ok: boolean; error?: string }>;
  plan: Plan;
  role: UserRole;
  canCustomizeLayout: boolean;
  cyberDuckUnlocked: boolean;
  isDonor: boolean;
  totalDonatedCents: number;
  quackUnlocked: boolean;
  unlockQuack: () => void;
  refreshEntitlements: () => Promise<void>;
  profilePublic: boolean;
  updateProfilePublic: (
    next: boolean,
  ) => Promise<{ ok: boolean; error?: string }>;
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
  const [accountDisplayName, setAccountDisplayName] = useState<string | null>(
    null,
  );
  const [visual, setVisual] = useState<VisualSettings>(DEFAULT_VISUAL_SETTINGS);
  const [layout, setLayout] = useState<LayoutConfig>(DEFAULT_LAYOUT_CONFIG);
  const [serverPlan, setServerPlan] = useState<Plan | null>(null);
  const [serverRole, setServerRole] = useState<UserRole | null>(null);
  const [cyberDuckUnlocked, setCyberDuckUnlocked] = useState<boolean>(false);
  const [isDonor, setIsDonor] = useState<boolean>(false);
  const [totalDonatedCents, setTotalDonatedCents] = useState<number>(0);
  const [profilePublic, setProfilePublic] = useState<boolean>(true);

  const guestRef = useRef<GuestIdentity>(guest);
  const visualRef = useRef<VisualSettings>(visual);
  const layoutRef = useRef<LayoutConfig>(layout);
  const userIdRef = useRef<string | null>(user?.id ?? null);
  const prevUserIdRef = useRef<string | null>(user?.id ?? null);
  const mutationVersionRef = useRef(0);
  const inFlightPutRef = useRef<Promise<void> | null>(null);
  const pendingPutPayloadRef = useRef<PreferencesUpdateRequest | null>(null);
  const putGenerationRef = useRef(0);

  guestRef.current = guest;
  userIdRef.current = user?.id ?? null;

  const plan: Plan = user ? (serverPlan ?? user.plan) : "free";
  const role: UserRole = user ? (serverRole ?? user.role) : "user";
  const canCustomizeLayout = hasProAccess({ plan, role });
  const canCustomizeLayoutRef = useRef<boolean>(canCustomizeLayout);
  canCustomizeLayoutRef.current = canCustomizeLayout;
  const cyberDuckUnlockedRef = useRef<boolean>(cyberDuckUnlocked);
  cyberDuckUnlockedRef.current = cyberDuckUnlocked;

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

    putGenerationRef.current += 1;
    pendingPutPayloadRef.current = null;
    inFlightPutRef.current = null;

    setServerPlan(null);
    setServerRole(null);
    setCyberDuckUnlocked(false);
    setIsDonor(false);
    setTotalDonatedCents(0);
    setProfilePublic(true);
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

        // Plan, role, donor status, and Cyber Duck unlock are strictly server-authoritative.
        setServerPlan(parsed.data.plan);
        setServerRole(parsed.data.role);
        setCyberDuckUnlocked(Boolean(parsed.data.cyberDuckUnlocked));
        setIsDonor(Boolean(parsed.data.isDonor));
        setTotalDonatedCents(parsed.data.totalDonatedCents ?? 0);
        setProfilePublic(parsed.data.profilePublic ?? true);

        if (mutationVersionRef.current !== fetchStartVersion) {
          return;
        }

        const mergedVisual: VisualSettings = {
          ...parsed.data.visualSettings,
          ...(visualRef.current.quackUnlocked ? { quackUnlocked: true } : {}),
        };
        visualRef.current = mergedVisual;
        layoutRef.current = parsed.data.activeLayout;

        setVisual(mergedVisual);
        setLayout(parsed.data.activeLayout);

        saveVisualSettings(mergedVisual);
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
      putGenerationRef.current += 1;
      pendingPutPayloadRef.current = null;
      inFlightPutRef.current = null;
    };
  }, [user?.id]);

  // Guard against tampered or stale localStorage custom layouts, themes, or cosmetics.
  const effectiveVisual = useMemo(
    () =>
      sanitizeVisualSettingsForEntitlement(visual, {
        isPro: canCustomizeLayout,
        cyberDuckUnlocked,
      }),
    [visual, canCustomizeLayout, cyberDuckUnlocked],
  );

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }
    const root = document.documentElement;
    root.dataset.theme = effectiveVisual.theme;
    root.dataset.font = effectiveVisual.fontFamily;
    root.dataset.size = effectiveVisual.fontSize;

    if (effectiveVisual.theme === "custom") {
      const tokens = deriveCustomThemeTokens(
        effectiveVisual.customTheme ?? DEFAULT_CUSTOM_THEME,
      );
      root.style.setProperty("--bg", tokens.bg);
      root.style.setProperty("--surface", tokens.surface);
      root.style.setProperty("--surface-alt", tokens.surfaceAlt);
      root.style.setProperty("--border", tokens.border);
      root.style.setProperty("--text", tokens.text);
      root.style.setProperty("--muted", tokens.muted);
      root.style.setProperty("--accent", tokens.accent);
      root.style.setProperty("--accent-secondary", tokens.accentSecondary);
      root.style.setProperty("--error", tokens.error);
      root.style.setProperty("--caret", tokens.caret);
    } else {
      for (const cssVar of CUSTOM_THEME_CSS_VARS) {
        root.style.removeProperty(cssVar);
      }
    }
  }, [
    effectiveVisual.theme,
    effectiveVisual.customTheme,
    effectiveVisual.fontFamily,
    effectiveVisual.fontSize,
  ]);

  const sendPutRequest = useCallback(
    async (
      payload: PreferencesUpdateRequest,
      expectedUserId: string,
      gen: number,
    ): Promise<void> => {
      if (
        typeof fetch !== "function" ||
        userIdRef.current !== expectedUserId ||
        putGenerationRef.current !== gen
      ) {
        return;
      }
      try {
        await fetch("/api/preferences", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      } catch {
        // Background sync fails silently; localStorage already holds the latest state.
      }
    },
    [],
  );

  const runQueuedPuts = useCallback(
    async (expectedUserId: string, gen: number): Promise<void> => {
      while (
        pendingPutPayloadRef.current !== null &&
        userIdRef.current === expectedUserId &&
        putGenerationRef.current === gen
      ) {
        const nextPayload = pendingPutPayloadRef.current;
        pendingPutPayloadRef.current = null;
        await sendPutRequest(nextPayload, expectedUserId, gen);
      }
    },
    [sendPutRequest],
  );

  const syncPreferencesToServer = useCallback(
    (payload: PreferencesUpdateRequest) => {
      const activeUserId = userIdRef.current;
      if (!activeUserId || typeof fetch !== "function") {
        return;
      }

      const gen = putGenerationRef.current;
      if (inFlightPutRef.current !== null) {
        pendingPutPayloadRef.current = {
          ...pendingPutPayloadRef.current,
          ...payload,
        };
        return;
      }

      pendingPutPayloadRef.current = payload;
      const queuedRun = runQueuedPuts(activeUserId, gen).finally(() => {
        if (inFlightPutRef.current === queuedRun) {
          inFlightPutRef.current = null;
        }
      });
      inFlightPutRef.current = queuedRun;
    },
    [runQueuedPuts],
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
      if (
        patch.duck?.finish === "cyber-duck" &&
        !cyberDuckUnlockedRef.current
      ) {
        return;
      }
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

      const activeUserId = userIdRef.current;
      if (
        !activeUserId ||
        !canCustomizeLayoutRef.current ||
        typeof fetch !== "function"
      ) {
        return {
          ok: false,
          error: "Pro membership required to save custom layouts.",
        };
      }

      const startGen = putGenerationRef.current;

      // Discard any older queued preset layout now superseded by this explicit save,
      // and serialize behind a chained promise mutex so concurrent saves never overlap.
      if (pendingPutPayloadRef.current?.activeLayout !== undefined) {
        const { activeLayout: _superseded, ...rest } =
          pendingPutPayloadRef.current;
        pendingPutPayloadRef.current =
          Object.keys(rest).length > 0 ? rest : null;
      }

      const previousPut = inFlightPutRef.current;
      let result: { ok: boolean; error?: string } = {
        ok: false,
        error: "Could not save custom layout.",
      };

      const saveTask = (async () => {
        if (previousPut !== null) {
          await previousPut.catch(() => undefined);
        }

        if (
          putGenerationRef.current !== startGen ||
          userIdRef.current !== activeUserId ||
          !canCustomizeLayoutRef.current
        ) {
          result = {
            ok: false,
            error: "Pro membership required to save custom layouts.",
          };
          return;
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
            result = { ok: false, error: message };
            return;
          }

          if (
            pendingPutPayloadRef.current?.activeLayout === undefined &&
            putGenerationRef.current === startGen
          ) {
            mutationVersionRef.current += 1;
            layoutRef.current = normalized;
            setLayout(normalized);
            saveLayoutConfig(normalized);
          }

          result = { ok: true };
        } catch {
          result = {
            ok: false,
            error: "Could not save custom layout.",
          };
        }
      })();

      const chained = saveTask
        .then(async () => {
          if (
            inFlightPutRef.current === chained &&
            putGenerationRef.current === startGen
          ) {
            await runQueuedPuts(activeUserId, startGen);
          }
        })
        .finally(() => {
          if (inFlightPutRef.current === chained) {
            inFlightPutRef.current = null;
          }
        });
      inFlightPutRef.current = chained;
      await saveTask;

      return result;
    },
    [runQueuedPuts],
  );

  const updateProfilePublic = useCallback(
    async (next: boolean): Promise<{ ok: boolean; error?: string }> => {
      const activeUserId = userIdRef.current;
      if (!activeUserId || typeof fetch !== "function") {
        return {
          ok: false,
          error: "Sign in to manage profile visibility.",
        };
      }

      const startGen = putGenerationRef.current;

      if (pendingPutPayloadRef.current?.profilePublic !== undefined) {
        const { profilePublic: _superseded, ...rest } =
          pendingPutPayloadRef.current;
        pendingPutPayloadRef.current =
          Object.keys(rest).length > 0 ? rest : null;
      }

      const previousPut = inFlightPutRef.current;
      let result: { ok: boolean; error?: string } = {
        ok: false,
        error: "Unable to update profile visibility right now.",
      };

      const saveTask = (async () => {
        if (previousPut !== null) {
          await previousPut.catch(() => undefined);
        }

        if (
          putGenerationRef.current !== startGen ||
          userIdRef.current !== activeUserId
        ) {
          result = {
            ok: false,
            error: "Session changed before privacy setting could be saved.",
          };
          return;
        }

        try {
          const response = await fetch("/api/preferences", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ profilePublic: next }),
          });

          if (
            putGenerationRef.current !== startGen ||
            userIdRef.current !== activeUserId
          ) {
            result = {
              ok: false,
              error: "Session changed before privacy setting could be saved.",
            };
            return;
          }

          if (!response.ok) {
            let errorMessage = "Unable to update profile visibility right now.";
            try {
              const payload = (await response.json()) as { error?: unknown };
              if (typeof payload.error === "string" && payload.error.trim()) {
                errorMessage = payload.error;
              }
            } catch {
              // Ignore non-JSON error responses.
            }
            result = { ok: false, error: errorMessage };
            return;
          }

          const raw: unknown = await response.json().catch(() => null);
          const parsed = PreferencesResponseSchema.safeParse(raw);
          setProfilePublic(
            parsed.success && parsed.data.profilePublic !== undefined
              ? parsed.data.profilePublic
              : next,
          );
          result = { ok: true };
        } catch {
          result = {
            ok: false,
            error: "Network error while updating profile visibility.",
          };
        }
      })();

      const trackedPut = saveTask.catch(() => undefined);
      inFlightPutRef.current = trackedPut;

      try {
        await saveTask;
      } finally {
        if (inFlightPutRef.current === trackedPut) {
          inFlightPutRef.current = null;
          if (pendingPutPayloadRef.current !== null) {
            const nextQueued = runQueuedPuts(activeUserId, startGen).finally(
              () => {
                if (inFlightPutRef.current === nextQueued) {
                  inFlightPutRef.current = null;
                }
              },
            );
            inFlightPutRef.current = nextQueued;
          }
        }
      }

      return result;
    },
    [runQueuedPuts],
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

  const unlockQuack = useCallback(() => {
    const next = VisualSettingsSchema.parse({
      ...visualRef.current,
      quackUnlocked: true,
      soundPack: "quack",
    });
    mutationVersionRef.current += 1;
    visualRef.current = next;
    setVisual(next);
    saveVisualSettings(next);
    syncPreferencesToServer({ visualSettings: next });
  }, [syncPreferencesToServer]);

  const refreshEntitlements = useCallback(async () => {
    if (!userIdRef.current || typeof fetch !== "function") {
      return;
    }
    try {
      const response = await fetch("/api/preferences", { method: "GET" });
      if (!response.ok) {
        return;
      }
      const raw: unknown = await response.json();
      const parsed = PreferencesResponseSchema.safeParse(raw);
      if (!parsed.success) {
        return;
      }
      setServerPlan(parsed.data.plan);
      setServerRole(parsed.data.role);
      setCyberDuckUnlocked(Boolean(parsed.data.cyberDuckUnlocked));
      setIsDonor(Boolean(parsed.data.isDonor));
      setTotalDonatedCents(parsed.data.totalDonatedCents ?? 0);
    } catch {
      // Ignore refresh failure; page reload or next nav will retry.
    }
  }, []);

  const activeLayout =
    canCustomizeLayout || matchesBuiltInPreset(layout)
      ? layout
      : DEFAULT_LAYOUT_CONFIG;

  const quackUnlocked = Boolean(effectiveVisual.quackUnlocked);

  const value = useMemo<PreferencesContextValue>(
    () => ({
      guest: effectiveGuest,
      updateGuestName,
      visual: effectiveVisual,
      updateVisual,
      activeLayout,
      selectFreePreset,
      saveCustomLayout,
      plan,
      role,
      canCustomizeLayout,
      cyberDuckUnlocked,
      isDonor,
      totalDonatedCents,
      quackUnlocked,
      unlockQuack,
      refreshEntitlements,
      profilePublic,
      updateProfilePublic,
    }),
    [
      effectiveGuest,
      updateGuestName,
      effectiveVisual,
      updateVisual,
      activeLayout,
      selectFreePreset,
      saveCustomLayout,
      plan,
      role,
      canCustomizeLayout,
      cyberDuckUnlocked,
      isDonor,
      totalDonatedCents,
      quackUnlocked,
      unlockQuack,
      refreshEntitlements,
      profilePublic,
      updateProfilePublic,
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

/**
 * Returns the preferences context when rendered inside `PreferencesProvider`, or `null` otherwise.
 */
export function useOptionalPreferences(): PreferencesContextValue | null {
  return useContext(PreferencesContext);
}
