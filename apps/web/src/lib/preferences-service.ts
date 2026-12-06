import {
  BUILT_IN_LAYOUT_PRESETS,
  CustomPresetsArraySchema,
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_VISUAL_SETTINGS,
  LayoutConfigSchema,
  PreferencesUpdateRequestSchema,
  VisualSettingsSchema,
  hasProAccess,
  type CustomLayoutPreset,
  type LayoutConfig,
  type Plan,
  type PreferencesResponse,
  type UserRole,
  type VisualSettings,
} from "@typing-game/shared";
import { eq } from "drizzle-orm";
import type { AppDatabase } from "../db";
import { userPreferences, users } from "../db/schema";
import type { AuthenticatedUser } from "./session";

export type PreferencesSessionIdentity = Pick<AuthenticatedUser, "id"> &
  Partial<Pick<AuthenticatedUser, "plan" | "role" | "displayName" | "email">>;

export interface PreferencesServiceDeps {
  db: AppDatabase | null;
  session: PreferencesSessionIdentity | null;
  now?: Date;
}

export type PreferencesErrorResult =
  | { status: 400 | 401 | 503; body: { error: string } }
  | { status: 403; body: { error: string; code: "PRO_REQUIRED" } };

export type PreferencesServiceResult =
  | { status: 200; body: PreferencesResponse }
  | PreferencesErrorResult;

export const PRO_REQUIRED_ERROR_BODY = {
  error: "Pro subscription required for custom layouts",
  code: "PRO_REQUIRED",
} as const;

function resolveDisplayName(
  displayName: string | null | undefined,
  name: string | null | undefined,
  email: string,
): string {
  const trimmedDisplay = displayName?.trim();
  if (trimmedDisplay && trimmedDisplay.length > 0) {
    return trimmedDisplay;
  }
  const trimmedName = name?.trim();
  if (trimmedName && trimmedName.length > 0) {
    return trimmedName;
  }
  const trimmedEmail = email.trim();
  return trimmedEmail.length > 0 ? trimmedEmail : "Player";
}

function parseVisualSettingsOrDefault(value: unknown): VisualSettings {
  const parsed = VisualSettingsSchema.safeParse(value);
  return parsed.success ? parsed.data : { ...DEFAULT_VISUAL_SETTINGS };
}

function parseLayoutConfigOrDefault(value: unknown): LayoutConfig {
  const parsed = LayoutConfigSchema.safeParse(value);
  return parsed.success ? parsed.data : { ...DEFAULT_LAYOUT_CONFIG };
}

function parseCustomPresetsOrDefault(value: unknown): CustomLayoutPreset[] {
  const parsed = CustomPresetsArraySchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}

/**
 * Verifies that a layout configuration exactly matches one of the two
 * built-in free presets (`minimal` or `arena`), preventing free users from
 * smuggling custom field values under a built-in `presetId`.
 */
export function matchesBuiltInPreset(layout: LayoutConfig): boolean {
  if (layout.presetId !== "minimal" && layout.presetId !== "arena") {
    return false;
  }
  const builtIn = BUILT_IN_LAYOUT_PRESETS[layout.presetId];
  return (
    layout.presetId === builtIn.presetId &&
    layout.raceTrackPosition === builtIn.raceTrackPosition &&
    layout.typingBoxWidth === builtIn.typingBoxWidth &&
    layout.sparklinePosition === builtIn.sparklinePosition &&
    layout.rivalDisplay === builtIn.rivalDisplay &&
    layout.hudDensity === builtIn.hudDensity
  );
}

export async function handleGetPreferences(
  deps: PreferencesServiceDeps,
): Promise<PreferencesServiceResult> {
  if (!deps.session) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }

  if (!deps.db) {
    return { status: 503, body: { error: "DATABASE_NOT_CONFIGURED" } };
  }

  const userId = deps.session.id;

  const [[userRow], [prefRow]] = await Promise.all([
    deps.db.select().from(users).where(eq(users.id, userId)).limit(1),
    deps.db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId))
      .limit(1),
  ]);

  if (!userRow) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }

  const plan: Plan = userRow.plan === "pro" ? "pro" : "free";
  const role: UserRole = userRow.role === "admin" ? "admin" : "user";

  return {
    status: 200,
    body: {
      visualSettings: parseVisualSettingsOrDefault(prefRow?.visualSettings),
      activeLayout: parseLayoutConfigOrDefault(prefRow?.activeLayout),
      customPresets: parseCustomPresetsOrDefault(prefRow?.customPresets),
      displayName: resolveDisplayName(
        userRow.displayName,
        userRow.name,
        userRow.email,
      ),
      plan,
      role,
    },
  };
}

export async function handleUpdatePreferences(
  rawBody: unknown,
  deps: PreferencesServiceDeps,
): Promise<PreferencesServiceResult> {
  if (!deps.session) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }

  const parsedBody = PreferencesUpdateRequestSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return { status: 400, body: { error: "INVALID_REQUEST" } };
  }

  if (!deps.db) {
    return { status: 503, body: { error: "DATABASE_NOT_CONFIGURED" } };
  }

  const userId = deps.session.id;
  const [userRow] = await deps.db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!userRow) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }

  // Review Focus #3: Authoritative server-side Pro/Admin entitlement check from Postgres
  const authoritativePlan: Plan = userRow.plan === "pro" ? "pro" : "free";
  const authoritativeRole: UserRole = userRow.role === "admin" ? "admin" : "user";
  const body = parsedBody.data;

  if (!hasProAccess({ plan: authoritativePlan, role: authoritativeRole })) {
    const requestsDisallowedLayout =
      body.activeLayout !== undefined && !matchesBuiltInPreset(body.activeLayout);
    const requestsCustomPresets =
      body.customPresets !== undefined && body.customPresets.length > 0;

    if (requestsDisallowedLayout || requestsCustomPresets) {
      return {
        status: 403,
        body: { ...PRO_REQUIRED_ERROR_BODY },
      };
    }
  }

  const now = deps.now ?? new Date();

  const updated = await deps.db.transaction(async (tx) => {
    const [existingPref] = await tx
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId))
      .limit(1);

    const nextVisualSettings =
      body.visualSettings ??
      parseVisualSettingsOrDefault(existingPref?.visualSettings);
    const nextActiveLayout =
      body.activeLayout ??
      parseLayoutConfigOrDefault(existingPref?.activeLayout);
    const nextCustomPresets =
      body.customPresets ??
      parseCustomPresetsOrDefault(existingPref?.customPresets);

    await tx
      .insert(userPreferences)
      .values({
        userId,
        visualSettings: nextVisualSettings,
        activeLayout: nextActiveLayout,
        customPresets: nextCustomPresets,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: {
          visualSettings: nextVisualSettings,
          activeLayout: nextActiveLayout,
          customPresets: nextCustomPresets,
          updatedAt: now,
        },
      });

    let nextDisplayName = resolveDisplayName(
      userRow.displayName,
      userRow.name,
      userRow.email,
    );

    if (body.displayName !== undefined) {
      await tx
        .update(users)
        .set({
          displayName: body.displayName,
          updatedAt: now,
        })
        .where(eq(users.id, userId));
      nextDisplayName = body.displayName;
    }

    return {
      visualSettings: nextVisualSettings,
      activeLayout: nextActiveLayout,
      customPresets: nextCustomPresets,
      displayName: nextDisplayName,
      plan: authoritativePlan,
      role: authoritativeRole,
    };
  });

  return {
    status: 200,
    body: updated,
  };
}
