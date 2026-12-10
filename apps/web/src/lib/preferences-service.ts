import {
  CYBER_DUCK_UNLOCK_WPM_TENTHS,
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_VISUAL_SETTINGS,
  LayoutConfigSchema,
  PreferencesUpdateRequestSchema,
  VisualSettingsSchema,
  hasProAccess,
  hasUnauthorizedSupporterVisuals,
  matchesBuiltInPreset,
  sanitizeVisualSettingsForEntitlement,
  type LayoutConfig,
  type Plan,
  type PreferencesResponse,
  type UserRole,
  type VisualSettings,
} from "@typing-game/shared";
import { eq, sql } from "drizzle-orm";
import type { AppDatabase } from "../db";
import { leaderboardEntries, userPreferences, users } from "../db/schema";
import { resolveDisplayName } from "./display-name";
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
  | {
      status: 403;
      body: { error: string; code: "PRO_REQUIRED" | "CYBER_DUCK_LOCKED" };
    };

export type PreferencesServiceResult =
  | { status: 200; body: PreferencesResponse }
  | PreferencesErrorResult;

export const PRO_REQUIRED_ERROR_BODY = {
  error: "Supporter Pack or Pro access required for custom layouts, themes, and supporter cosmetics",
  code: "PRO_REQUIRED",
} as const;

export const CYBER_DUCK_LOCKED_ERROR_BODY = {
  error: "Reach 150 WPM on a ranked sprint to unlock Cyber Duck",
  code: "CYBER_DUCK_LOCKED",
} as const;

export async function isCyberDuckUnlocked(
  db: AppDatabase,
  userId: string,
): Promise<boolean> {
  const [row] = await db
    .select({
      maxWpmTenths: sql<number>`coalesce(max(${leaderboardEntries.bestWpmTenths}), 0)::int`,
    })
    .from(leaderboardEntries)
    .where(eq(leaderboardEntries.userId, userId));

  return Number(row?.maxWpmTenths ?? 0) >= CYBER_DUCK_UNLOCK_WPM_TENTHS;
}

function parseVisualSettingsOrDefault(value: unknown): VisualSettings {
  const parsed = VisualSettingsSchema.safeParse(value);
  return parsed.success ? parsed.data : { ...DEFAULT_VISUAL_SETTINGS };
}

function parseLayoutConfigOrDefault(value: unknown): LayoutConfig {
  const parsed = LayoutConfigSchema.safeParse(value);
  return parsed.success ? parsed.data : { ...DEFAULT_LAYOUT_CONFIG };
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

  const [[userRow], [prefRow], cyberDuckUnlocked] = await Promise.all([
    deps.db.select().from(users).where(eq(users.id, userId)).limit(1),
    deps.db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId))
      .limit(1),
    isCyberDuckUnlocked(deps.db, userId),
  ]);

  if (!userRow) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }

  const plan: Plan = userRow.plan === "pro" ? "pro" : "free";
  const role: UserRole = userRow.role === "admin" ? "admin" : "user";
  const isPro = hasProAccess({ plan, role });
  const isDonor = userRow.donatedAt !== null;

  return {
    status: 200,
    body: {
      visualSettings: sanitizeVisualSettingsForEntitlement(
        parseVisualSettingsOrDefault(prefRow?.visualSettings),
        { isPro, cyberDuckUnlocked },
      ),
      activeLayout: parseLayoutConfigOrDefault(prefRow?.activeLayout),
      displayName: resolveDisplayName(userRow.displayName, userRow.name),
      plan,
      role,
      profilePublic: Boolean(userRow.profilePublic),
      ...(cyberDuckUnlocked ? { cyberDuckUnlocked: true } : {}),
      ...(isDonor ? { isDonor: true } : {}),
      ...(userRow.totalDonatedCents > 0
        ? { totalDonatedCents: userRow.totalDonatedCents }
        : {}),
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
  const [[userRow], cyberDuckUnlocked] = await Promise.all([
    deps.db.select().from(users).where(eq(users.id, userId)).limit(1),
    isCyberDuckUnlocked(deps.db, userId),
  ]);

  if (!userRow) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }

  // Review Focus #3: Authoritative server-side Pro/Admin entitlement check from Postgres
  const authoritativePlan: Plan = userRow.plan === "pro" ? "pro" : "free";
  const authoritativeRole: UserRole = userRow.role === "admin" ? "admin" : "user";
  const isPro = hasProAccess({
    plan: authoritativePlan,
    role: authoritativeRole,
  });
  const isDonor = userRow.donatedAt !== null;
  const body = parsedBody.data;

  if (!isPro) {
    const requestsDisallowedLayout =
      body.activeLayout !== undefined && !matchesBuiltInPreset(body.activeLayout);
    const requestsDisallowedVisuals = hasUnauthorizedSupporterVisuals(
      body.visualSettings,
      false,
    );

    if (requestsDisallowedLayout || requestsDisallowedVisuals) {
      return {
        status: 403,
        body: { ...PRO_REQUIRED_ERROR_BODY },
      };
    }
  }

  if (
    body.visualSettings?.duck?.finish === "cyber-duck" &&
    !cyberDuckUnlocked
  ) {
    return {
      status: 403,
      body: { ...CYBER_DUCK_LOCKED_ERROR_BODY },
    };
  }

  const now = deps.now ?? new Date();

  const updated = await deps.db.transaction(async (tx) => {
    const [existingPref] = await tx
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId))
      .limit(1);

    const existingVisual = parseVisualSettingsOrDefault(
      existingPref?.visualSettings,
    );
    const mergedVisualInput = body.visualSettings
      ? {
          ...body.visualSettings,
          ...(existingVisual.quackUnlocked ? { quackUnlocked: true } : {}),
        }
      : existingVisual;

    const nextVisualSettings = sanitizeVisualSettingsForEntitlement(
      mergedVisualInput,
      { isPro, cyberDuckUnlocked },
    );
    const nextActiveLayout =
      body.activeLayout ??
      parseLayoutConfigOrDefault(existingPref?.activeLayout);

    await tx
      .insert(userPreferences)
      .values({
        userId,
        visualSettings: nextVisualSettings,
        activeLayout: nextActiveLayout,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: {
          visualSettings: nextVisualSettings,
          activeLayout: nextActiveLayout,
          updatedAt: now,
        },
      });

    let nextDisplayName = resolveDisplayName(userRow.displayName, userRow.name);
    let nextProfilePublic = Boolean(userRow.profilePublic);

    if (body.displayName !== undefined || body.profilePublic !== undefined) {
      const userUpdates: {
        displayName?: string;
        profilePublic?: boolean;
        updatedAt: Date;
      } = { updatedAt: now };

      if (body.displayName !== undefined) {
        userUpdates.displayName = body.displayName;
        nextDisplayName = body.displayName;
      }
      if (body.profilePublic !== undefined) {
        userUpdates.profilePublic = body.profilePublic;
        nextProfilePublic = body.profilePublic;
      }

      await tx.update(users).set(userUpdates).where(eq(users.id, userId));
    }

    return {
      visualSettings: nextVisualSettings,
      activeLayout: nextActiveLayout,
      displayName: nextDisplayName,
      plan: authoritativePlan,
      role: authoritativeRole,
      profilePublic: nextProfilePublic,
      ...(cyberDuckUnlocked ? { cyberDuckUnlocked: true } : {}),
      ...(isDonor ? { isDonor: true } : {}),
      ...(userRow.totalDonatedCents > 0
        ? { totalDonatedCents: userRow.totalDonatedCents }
        : {}),
    };
  });

  return {
    status: 200,
    body: updated,
  };
}
