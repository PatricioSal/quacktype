// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import {
  PlayerSearchResponseSchema,
  PublicPlayerProfileResponseSchema,
} from "@typing-game/shared";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppDatabase } from "@/db";
import { schema, users } from "@/db/schema";
import { settleMatchResult } from "@/db/settlement";
import {
  handleGetPublicPlayer,
  handleSearchPlayers,
} from "@/lib/players-service";
import { handleUpdatePreferences } from "@/lib/preferences-service";

const DRIZZLE_DIR = path.resolve(
  import.meta.dirname,
  "../../../../../drizzle",
);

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

describe("Public Players API service (/api/players, PGlite)", () => {
  let client: PGlite;
  let db: AppDatabase;

  beforeEach(async () => {
    client = new PGlite();
    await applyGeneratedMigrations(client);
    db = drizzle(client, { schema }) as unknown as AppDatabase;
  });

  afterEach(async () => {
    await client.close();
  });

  it("returns identical 404 PLAYER_NOT_FOUND for missing and private accounts (anti-enumeration)", async () => {
    await db.insert(users).values({
      id: "user_private",
      name: "PrivatePlayer",
      email: "priv@example.com",
      displayName: "PrivatePlayer",
      profilePublic: false,
    });

    const missingRes = await handleGetPublicPlayer("nonexistent_id", { db });
    const privateRes = await handleGetPublicPlayer("user_private", { db });

    expect(missingRes).toEqual({
      status: 404,
      body: { error: "PLAYER_NOT_FOUND" },
    });
    expect(privateRes).toEqual(missingRes);
  });

  it("validates player IDs and handles unconfigured database gracefully", async () => {
    expect(await handleGetPublicPlayer("bad/id", { db })).toEqual({
      status: 400,
      body: { error: "INVALID_PLAYER_ID" },
    });
    expect(await handleGetPublicPlayer("user_1", { db: null })).toEqual({
      status: 503,
      body: { error: "DATABASE_NOT_CONFIGURED" },
    });

    expect(await handleSearchPlayers({ q: "a" }, { db })).toEqual({
      status: 400,
      body: { error: "INVALID_QUERY" },
    });
    expect(
      await handleSearchPlayers({ q: "ada@example.com" }, { db }),
    ).toEqual({
      status: 400,
      body: { error: "INVALID_QUERY" },
    });
    expect(
      await handleSearchPlayers({ q: "a".repeat(21) }, { db }),
    ).toEqual({
      status: 400,
      body: { error: "INVALID_QUERY" },
    });
    expect(
      await handleSearchPlayers({ q: "Ada", limit: "21" }, { db }),
    ).toEqual({
      status: 400,
      body: { error: "INVALID_QUERY" },
    });

    const unconfiguredSearch = await handleSearchPlayers(
      { q: "Ada" },
      { db: null },
    );
    expect(unconfiguredSearch).toEqual({
      status: 200,
      body: { query: "Ada", players: [] },
      headers: { "X-Players-Storage": "unconfigured" },
    });
  });

  it("persists profilePublic toggle via PUT /api/preferences and immediately hides/restores public profile and search visibility", async () => {
    await db.insert(users).values({
      id: "user_toggle",
      name: "ToggleDuck",
      email: "toggle@example.com",
      displayName: "ToggleDuck",
      plan: "free",
      role: "user",
      profilePublic: true,
    });

    await settleMatchResult(db, {
      matchId: "m_toggle_1",
      userId: "user_toggle",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 1015,
      grossWpmTenths: 1030,
      accuracyBps: 9800,
      durationMs: 19_000,
      wordsTyped: 30,
    });

    // Initially visible
    const initialGet = await handleGetPublicPlayer("user_toggle", { db });
    expect(initialGet.status).toBe(200);
    if (initialGet.status === 200) {
      expect(() =>
        PublicPlayerProfileResponseSchema.parse(initialGet.body),
      ).not.toThrow();
    }
    const initialSearch = await handleSearchPlayers({ q: "Toggle" }, { db });
    expect(initialSearch.status).toBe(200);
    if (initialSearch.status === 200) {
      expect(() =>
        PlayerSearchResponseSchema.parse(initialSearch.body),
      ).not.toThrow();
      expect(initialSearch.body.players).toHaveLength(1);
    }

    // Switch to private
    const hideRes = await handleUpdatePreferences(
      { profilePublic: false },
      { db, session: { id: "user_toggle" } },
    );
    expect(hideRes.status).toBe(200);
    if (hideRes.status === 200) {
      expect(hideRes.body.profilePublic).toBe(false);
    }

    expect(await handleGetPublicPlayer("user_toggle", { db })).toEqual({
      status: 404,
      body: { error: "PLAYER_NOT_FOUND" },
    });
    const hiddenSearch = await handleSearchPlayers({ q: "Toggle" }, { db });
    expect(hiddenSearch).toEqual({
      status: 200,
      body: { query: "Toggle", players: [] },
    });

    // Switch back to public
    const showRes = await handleUpdatePreferences(
      { profilePublic: true },
      { db, session: { id: "user_toggle" } },
    );
    expect(showRes.status).toBe(200);
    if (showRes.status === 200) {
      expect(showRes.body.profilePublic).toBe(true);
    }

    const restoredGet = await handleGetPublicPlayer("user_toggle", { db });
    expect(restoredGet.status).toBe(200);
    const restoredSearch = await handleSearchPlayers({ q: "Toggle" }, { db });
    expect(restoredSearch.status).toBe(200);
    if (restoredSearch.status === 200) {
      expect(restoredSearch.body.players).toHaveLength(1);
    }
  });
});
