// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import {
  BUILT_IN_LAYOUT_PRESETS,
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_VISUAL_SETTINGS,
  PreferencesResponseSchema,
  type LayoutConfig,
  type Plan,
  type UserRole,
  type VisualSettings,
} from "@typing-game/shared";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppDatabase } from "@/db";
import { leaderboardEntries, schema, userPreferences, users } from "@/db/schema";
import {
  handleGetPreferences,
  handleUpdatePreferences,
} from "@/lib/preferences-service";
import type { AuthenticatedUser } from "@/lib/session";
import { GET as preferencesRouteGet, PUT as preferencesRoutePut } from "../route";

const DRIZZLE_DIR = path.resolve(import.meta.dirname, "../../../../../drizzle");

async function applyGeneratedMigrations(client: PGlite): Promise<void> {
  const sqlFiles = readdirSync(DRIZZLE_DIR)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  expect(sqlFiles.length).toBeGreaterThan(0);

  for (const file of sqlFiles) {
    const migrationSql = readFileSync(path.join(DRIZZLE_DIR, file), "utf8");
    const statements = migrationSql
      .split("--> statement-breakpoint")
      .map((stmt) => stmt.trim())
      .filter((stmt) => stmt.length > 0);

    for (const statement of statements) {
      await client.exec(statement);
    }
  }
}

async function createTestDb(): Promise<{ client: PGlite; db: AppDatabase }> {
  const client = new PGlite();
  await applyGeneratedMigrations(client);
  const db = drizzle(client, { schema }) as unknown as AppDatabase;
  return { client, db };
}

async function seedUser(
  db: AppDatabase,
  user: {
    id: string;
    name: string;
    displayName: string | null;
    email: string;
    plan: Plan;
    role?: UserRole;
  },
): Promise<AuthenticatedUser> {
  const role: UserRole = user.role ?? "user";
  await db.insert(users).values({
    id: user.id,
    name: user.name,
    email: user.email,
    displayName: user.displayName,
    image: null,
    plan: user.plan,
    role,
  });

  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName ?? user.name,
    image: null,
    plan: user.plan,
    role,
  };
}

function makeCustomLayout(overrides: Partial<LayoutConfig> = {}): LayoutConfig {
  return {
    presetId: "custom",
    raceTrackPosition: "right",
    typingBoxWidth: "narrow",
    sparklinePosition: "sidebar",
    rivalDisplay: "bars",
    hudDensity: "detailed",
    ...overrides,
  };
}

describe("Preferences & Pro Entitlement API (/api/preferences, PGlite real Postgres)", () => {
  let client: PGlite;
  let db: AppDatabase;
  let freeUser: AuthenticatedUser;
  let proUser: AuthenticatedUser;

  beforeEach(async () => {
    const setup = await createTestDb();
    client = setup.client;
    db = setup.db;
    freeUser = await seedUser(db, {
      id: "user-free",
      name: "Free Player",
      displayName: "FreeRunner",
      email: "free@example.com",
      plan: "free",
    });
    proUser = await seedUser(db, {
      id: "user-pro",
      name: "Pro Player",
      displayName: "ProTypist",
      email: "pro@example.com",
      plan: "pro",
    });
  });

  afterEach(async () => {
    await client.close();
  });

  it("returns 401 UNAUTHORIZED when unauthenticated on GET and PUT (service & route handlers)", async () => {
    const getRes = await handleGetPreferences({ db, session: null });
    expect(getRes).toEqual({
      status: 401,
      body: { error: "UNAUTHORIZED" },
    });

    const putRes = await handleUpdatePreferences(
      { visualSettings: { ...DEFAULT_VISUAL_SETTINGS, theme: "nord" } },
      { db, session: null },
    );
    expect(putRes).toEqual({
      status: 401,
      body: { error: "UNAUTHORIZED" },
    });

    const originalDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      const routeGet = await preferencesRouteGet(
        new Request("http://localhost:3000/api/preferences", { method: "GET" }),
      );
      expect(routeGet.status).toBe(401);
      expect(routeGet.headers.get("cache-control")).toBe("no-store");
      expect(await routeGet.json()).toEqual({ error: "UNAUTHORIZED" });

      const routePut = await preferencesRoutePut(
        new Request("http://localhost:3000/api/preferences", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ displayName: "Guest1" }),
        }),
      );
      expect(routePut.status).toBe(401);
      expect(routePut.headers.get("cache-control")).toBe("no-store");
      expect(await routePut.json()).toEqual({ error: "UNAUTHORIZED" });
    } finally {
      if (originalDbUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = originalDbUrl;
      }
    }
  });

  it("returns 503 DATABASE_NOT_CONFIGURED when db is null for authenticated calls", async () => {
    const getRes = await handleGetPreferences({ db: null, session: freeUser });
    expect(getRes).toEqual({
      status: 503,
      body: { error: "DATABASE_NOT_CONFIGURED" },
    });

    const putRes = await handleUpdatePreferences(
      { displayName: "ValidName" },
      { db: null, session: freeUser },
    );
    expect(putRes).toEqual({
      status: 503,
      body: { error: "DATABASE_NOT_CONFIGURED" },
    });
  });

  it("GET returns defaults when no user_preferences row exists yet", async () => {
    const res = await handleGetPreferences({ db, session: freeUser });
    expect(res.status).toBe(200);
    if (res.status !== 200) throw new Error("Expected 200");

    expect(() => PreferencesResponseSchema.parse(res.body)).not.toThrow();
    expect(res.body).toEqual({
      visualSettings: DEFAULT_VISUAL_SETTINGS,
      activeLayout: DEFAULT_LAYOUT_CONFIG,
      displayName: "FreeRunner",
      plan: "free",
      role: "user",
      profilePublic: true,
    });
    expect("customPresets" in res.body).toBe(false);

    // Also verifies fallback to users.name when users.displayName is null, and Player (never email) when both are blank
    const noDisplayUser = await seedUser(db, {
      id: "user-no-display",
      name: "Fallback Name",
      displayName: null,
      email: "fallback@example.com",
      plan: "pro",
    });
    const fallbackRes = await handleGetPreferences({ db, session: noDisplayUser });
    expect(fallbackRes.status).toBe(200);
    if (fallbackRes.status !== 200) throw new Error("Expected 200");
    expect(fallbackRes.body.displayName).toBe("Fallback Name");
    expect(fallbackRes.body.plan).toBe("pro");

    const blankNamesUser = await seedUser(db, {
      id: "user-blank-names",
      name: "   ",
      displayName: null,
      email: "hidden@example.com",
      plan: "free",
    });
    const blankNamesRes = await handleGetPreferences({ db, session: blankNamesUser });
    expect(blankNamesRes.status).toBe(200);
    if (blankNamesRes.status !== 200) throw new Error("Expected 200");
    expect(blankNamesRes.body.displayName).toBe("Player");
  });

  it("allows free users to save visualSettings, displayName, and built-in arena preset, and persists them", async () => {
    const updatedVisual: VisualSettings = {
      ...DEFAULT_VISUAL_SETTINGS,
      theme: "nord",
      fontFamily: "fira-code",
      fontSize: "lg",
      caretStyle: "block",
      soundEnabled: true,
    };

    const putRes = await handleUpdatePreferences(
      {
        visualSettings: updatedVisual,
        activeLayout: BUILT_IN_LAYOUT_PRESETS.arena,
        displayName: "  SpeedyFree  ",
      },
      { db, session: freeUser },
    );

    expect(putRes.status).toBe(200);
    if (putRes.status !== 200) throw new Error("Expected 200");

    expect(() => PreferencesResponseSchema.parse(putRes.body)).not.toThrow();
    expect(putRes.body).toEqual({
      visualSettings: updatedVisual,
      activeLayout: BUILT_IN_LAYOUT_PRESETS.arena,
      displayName: "SpeedyFree",
      plan: "free",
      role: "user",
      profilePublic: true,
    });

    // Round-trip via GET
    const getRes = await handleGetPreferences({ db, session: freeUser });
    expect(getRes.status).toBe(200);
    if (getRes.status !== 200) throw new Error("Expected 200");
    expect(getRes.body).toEqual(putRes.body);

    // Confirm Postgres tables updated
    const [dbUser] = await db
      .select()
      .from(users)
      .where(eq(users.id, freeUser.id));
    expect(dbUser?.displayName).toBe("SpeedyFree");

    const [dbPref] = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, freeUser.id));
    expect(dbPref?.visualSettings).toEqual(updatedVisual);
    expect(dbPref?.activeLayout).toEqual(BUILT_IN_LAYOUT_PRESETS.arena);
  });

  it("Review Focus #3: rejects free user custom layout, smuggled built-in fields, and stale pro session with 403 PRO_REQUIRED without mutating Postgres", async () => {
    // Seed an initial saved preference row so we can prove Postgres stays untouched
    const initialVisual: VisualSettings = {
      ...DEFAULT_VISUAL_SETTINGS,
      theme: "terminal",
    };
    const seedPut = await handleUpdatePreferences(
      {
        visualSettings: initialVisual,
        activeLayout: BUILT_IN_LAYOUT_PRESETS.minimal,
        displayName: "InitialFree",
      },
      { db, session: freeUser },
    );
    expect(seedPut.status).toBe(200);

    const attemptedVisual: VisualSettings = {
      ...DEFAULT_VISUAL_SETTINGS,
      theme: "paper",
    };

    // Case 1: presetId === "custom"
    const customLayoutRes = await handleUpdatePreferences(
      {
        visualSettings: attemptedVisual,
        activeLayout: makeCustomLayout(),
        displayName: "ShouldNotSave",
      },
      { db, session: freeUser },
    );
    expect(customLayoutRes).toEqual({
      status: 403,
      body: {
        error: "Supporter Pack or Pro access required for custom layouts, themes, and supporter cosmetics",
        code: "PRO_REQUIRED",
      },
    });

    // Case 2: smuggled custom field disguised under presetId: "minimal"
    const smuggledMinimalRes = await handleUpdatePreferences(
      {
        visualSettings: attemptedVisual,
        activeLayout: {
          ...BUILT_IN_LAYOUT_PRESETS.minimal,
          typingBoxWidth: "narrow",
        },
        displayName: "ShouldNotSave3",
      },
      { db, session: freeUser },
    );
    expect(smuggledMinimalRes).toEqual({
      status: 403,
      body: {
        error: "Supporter Pack or Pro access required for custom layouts, themes, and supporter cosmetics",
        code: "PRO_REQUIRED",
      },
    });

    // Case 4: smuggled custom field disguised under presetId: "arena"
    const smuggledArenaRes = await handleUpdatePreferences(
      {
        activeLayout: {
          ...BUILT_IN_LAYOUT_PRESETS.arena,
          hudDensity: "compact",
        },
      },
      { db, session: freeUser },
    );
    expect(smuggledArenaRes).toEqual({
      status: 403,
      body: {
        error: "Supporter Pack or Pro access required for custom layouts, themes, and supporter cosmetics",
        code: "PRO_REQUIRED",
      },
    });

    // Case 5: stale session claiming plan === "pro" while authoritative DB users.plan === "free"
    const staleProSession: AuthenticatedUser = {
      ...freeUser,
      plan: "pro",
    };
    const staleSessionRes = await handleUpdatePreferences(
      {
        activeLayout: makeCustomLayout(),
      },
      { db, session: staleProSession },
    );
    expect(staleSessionRes).toEqual({
      status: 403,
      body: {
        error: "Supporter Pack or Pro access required for custom layouts, themes, and supporter cosmetics",
        code: "PRO_REQUIRED",
      },
    });

    // Case 6: stale session claiming role === "admin" while authoritative DB users.role === "user"
    const staleAdminSession: AuthenticatedUser = {
      ...freeUser,
      role: "admin",
    };
    const staleAdminRes = await handleUpdatePreferences(
      {
        activeLayout: makeCustomLayout(),
      },
      { db, session: staleAdminSession },
    );
    expect(staleAdminRes).toEqual({
      status: 403,
      body: {
        error: "Supporter Pack or Pro access required for custom layouts, themes, and supporter cosmetics",
        code: "PRO_REQUIRED",
      },
    });

    // Verify Postgres was NOT mutated by any of the 6 rejected requests
    const [dbUser] = await db
      .select()
      .from(users)
      .where(eq(users.id, freeUser.id));
    expect(dbUser?.displayName).toBe("InitialFree");

    const [dbPref] = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, freeUser.id));
    expect(dbPref?.visualSettings).toEqual(initialVisual);
    expect(dbPref?.activeLayout).toEqual(BUILT_IN_LAYOUT_PRESETS.minimal);
    expect("customPresets" in (dbPref ?? {})).toBe(false);
  });

  it("allows Pro users to save custom activeLayout and round-trips via GET", async () => {
    const customLayout = makeCustomLayout();
    const proVisual: VisualSettings = {
      ...DEFAULT_VISUAL_SETTINGS,
      theme: "warm-sand",
      caretStyle: "underline",
    };

    const putRes = await handleUpdatePreferences(
      {
        visualSettings: proVisual,
        activeLayout: customLayout,
        displayName: "GrandMaster",
      },
      { db, session: proUser },
    );

    expect(putRes.status).toBe(200);
    if (putRes.status !== 200) throw new Error("Expected 200");

    expect(() => PreferencesResponseSchema.parse(putRes.body)).not.toThrow();
    expect(putRes.body).toEqual({
      visualSettings: proVisual,
      activeLayout: customLayout,
      displayName: "GrandMaster",
      plan: "pro",
      role: "user",
      profilePublic: true,
    });

    // Partial update preserves existing activeLayout
    const partialRes = await handleUpdatePreferences(
      {
        visualSettings: { ...proVisual, soundEnabled: true },
      },
      { db, session: proUser },
    );
    expect(partialRes.status).toBe(200);
    if (partialRes.status !== 200) throw new Error("Expected 200");
    expect(partialRes.body.visualSettings.soundEnabled).toBe(true);
    expect(partialRes.body.activeLayout).toEqual(customLayout);
    expect(partialRes.body.displayName).toBe("GrandMaster");

    // Round-trip via GET
    const getRes = await handleGetPreferences({ db, session: proUser });
    expect(getRes.status).toBe(200);
    if (getRes.status !== 200) throw new Error("Expected 200");
    expect(getRes.body).toEqual(partialRes.body);
  });

  it("allows Admin users (even with plan === 'free') to save custom layouts and round-trips role: 'admin'", async () => {
    const adminUser = await seedUser(db, {
      id: "user-admin",
      name: "Site Owner",
      displayName: "Owner",
      email: "owner@example.com",
      plan: "free",
      role: "admin",
    });

    const customLayout = makeCustomLayout();
    const putRes = await handleUpdatePreferences(
      { activeLayout: customLayout },
      { db, session: adminUser },
    );

    expect(putRes.status).toBe(200);
    if (putRes.status !== 200) throw new Error("Expected 200");
    expect(() => PreferencesResponseSchema.parse(putRes.body)).not.toThrow();
    expect(putRes.body.plan).toBe("free");
    expect(putRes.body.role).toBe("admin");
    expect(putRes.body.activeLayout).toEqual(customLayout);

    const getRes = await handleGetPreferences({ db, session: adminUser });
    expect(getRes.status).toBe(200);
    if (getRes.status !== 200) throw new Error("Expected 200");
    expect(getRes.body.role).toBe("admin");
    expect(getRes.body.activeLayout).toEqual(customLayout);
  });

  it("rejects invalid payloads (invalid displayName, malformed shapes) with 400 without mutating Postgres", async () => {
    const shortNameRes = await handleUpdatePreferences(
      {
        displayName: "x",
      },
      { db, session: freeUser },
    );
    expect(shortNameRes.status).toBe(400);

    const badCharsNameRes = await handleUpdatePreferences(
      {
        displayName: "bad<script>",
      },
      { db, session: freeUser },
    );
    expect(badCharsNameRes.status).toBe(400);

    const badThemeRes = await handleUpdatePreferences(
      {
        visualSettings: { ...DEFAULT_VISUAL_SETTINGS, theme: "neon-pink" },
      },
      { db, session: freeUser },
    );
    expect(badThemeRes.status).toBe(400);

    // Ensure no user_preferences rows were created by invalid payloads
    const allPrefs = await db.select().from(userPreferences);
    expect(allPrefs).toHaveLength(0);
  });

  it("blocks equipping Cyber Duck with 403 CYBER_DUCK_LOCKED until the user achieves >= 150.0 WPM on a ranked sprint", async () => {
    const cyberVisual: VisualSettings = {
      ...DEFAULT_VISUAL_SETTINGS,
      duck: {
        finish: "cyber-duck",
        accessory: "none",
        trail: "sparks",
      },
    };

    const lockedPut = await handleUpdatePreferences(
      { visualSettings: cyberVisual },
      { db, session: freeUser },
    );
    expect(lockedPut).toEqual({
      status: 403,
      body: {
        error: "Reach 150 WPM on a ranked sprint to unlock Cyber Duck",
        code: "CYBER_DUCK_LOCKED",
      },
    });

    await db.insert(leaderboardEntries).values({
      userId: freeUser.id,
      difficulty: "easy",
      mode: "single",
      bestWpmTenths: 1512,
      accuracyBps: 9850,
      matchId: "match-150-unlock",
    });

    const unlockedPut = await handleUpdatePreferences(
      { visualSettings: cyberVisual },
      { db, session: freeUser },
    );
    expect(unlockedPut.status).toBe(200);
    if (unlockedPut.status !== 200) throw new Error("Expected 200");
    expect(unlockedPut.body.cyberDuckUnlocked).toBe(true);
    expect(unlockedPut.body.visualSettings.duck?.finish).toBe("cyber-duck");

    const unlockedGet = await handleGetPreferences({ db, session: freeUser });
    expect(unlockedGet.status).toBe(200);
    if (unlockedGet.status !== 200) throw new Error("Expected 200");
    expect(unlockedGet.body.cyberDuckUnlocked).toBe(true);
    expect(unlockedGet.body.visualSettings.duck?.finish).toBe("cyber-duck");
  });

  it("gates custom themes, supporter cosmetics, and supporter sound packs behind Pro while allowing secret Quack for free users", async () => {
    // Free user rejected on custom theme, supporter cosmetics, and supporter sound pack
    for (const badVisual of [
      { ...DEFAULT_VISUAL_SETTINGS, theme: "custom" as const },
      { ...DEFAULT_VISUAL_SETTINGS, soundPack: "thocky" as const },
      {
        ...DEFAULT_VISUAL_SETTINGS,
        duck: {
          finish: "royal-obsidian" as const,
          accessory: "golden-top-hat" as const,
          trail: "gold-stardust" as const,
          frame: "supporter-gold" as const,
        },
      },
    ]) {
      const blocked = await handleUpdatePreferences(
        { visualSettings: badVisual },
        { db, session: freeUser },
      );
      expect(blocked.status).toBe(403);
    }

    // Free user IS allowed to unlock and use the secret Quack keystroke sound
    const quackRes = await handleUpdatePreferences(
      {
        visualSettings: {
          ...DEFAULT_VISUAL_SETTINGS,
          quackUnlocked: true,
          soundPack: "quack",
        },
      },
      { db, session: freeUser },
    );
    expect(quackRes.status).toBe(200);
    if (quackRes.status !== 200) throw new Error("Expected 200");
    expect(quackRes.body.visualSettings.quackUnlocked).toBe(true);
    expect(quackRes.body.visualSettings.soundPack).toBe("quack");

    // Pro user can save custom theme + supporter cosmetics + supporter sound pack
    const supporterVisual: VisualSettings = {
      ...DEFAULT_VISUAL_SETTINGS,
      theme: "custom",
      customTheme: {
        bg: "#101218",
        surface: "#181b24",
        text: "#f3f4f6",
        accent: "#facc15",
        error: "#f87171",
        caret: "#2dd4bf",
      },
      soundPack: "typewriter",
      badgePreference: "supporter",
      duck: {
        finish: "iridescent-holo",
        accessory: "golden-top-hat",
        trail: "gold-stardust",
        frame: "supporter-holo",
      },
    };

    const proSave = await handleUpdatePreferences(
      { visualSettings: supporterVisual },
      { db, session: proUser },
    );
    expect(proSave.status).toBe(200);

    // If Pro user is downgraded (e.g. refund), GET /api/preferences sanitizes back to free defaults
    await db
      .update(users)
      .set({ plan: "free" })
      .where(eq(users.id, proUser.id));

    const downgradedGet = await handleGetPreferences({ db, session: proUser });
    expect(downgradedGet.status).toBe(200);
    if (downgradedGet.status !== 200) throw new Error("Expected 200");
    expect(downgradedGet.body.visualSettings.theme).toBe("obsidian");
    expect(downgradedGet.body.visualSettings.soundPack).toBe("classic");
    expect(downgradedGet.body.visualSettings.duck).toEqual({
      finish: "mallard-teal",
      accessory: "shades",
      trail: "minimal-line",
    });
  });

  it("allows free users to disable showRivalCursors and round-trips via GET /api/preferences", async () => {
    const putRes = await handleUpdatePreferences(
      {
        visualSettings: {
          ...DEFAULT_VISUAL_SETTINGS,
          showRivalCursors: false,
        },
      },
      { db, session: freeUser },
    );
    expect(putRes.status).toBe(200);
    if (putRes.status !== 200) throw new Error("Expected 200");
    expect(putRes.body.visualSettings.showRivalCursors).toBe(false);

    const getRes = await handleGetPreferences({ db, session: freeUser });
    expect(getRes.status).toBe(200);
    if (getRes.status !== 200) throw new Error("Expected 200");
    expect(getRes.body.visualSettings.showRivalCursors).toBe(false);
  });
});
