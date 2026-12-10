// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import {
  DEFAULT_VISUAL_SETTINGS,
  FriendsListResponseSchema,
  type DuckCosmetics,
} from "@typing-game/shared";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  acceptFriendRequest,
  getFriendRelationship,
  getFriendsList,
  MAX_OUTGOING_REQUESTS_PER_USER,
  removeFriendshipOrRequest,
  sendFriendRequest,
} from "../friends";
import type { AppDatabase } from "../index";
import { friendships, schema, userPreferences, users } from "../schema";
import { settleMatchResult } from "../settlement";

const DRIZZLE_DIR = path.resolve(import.meta.dirname, "../../../drizzle");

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

describe("Friends DB lifecycle & privacy hardening (PGlite)", () => {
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

  it("supports send -> list -> accept -> remove lifecycle with strict zero-leakage and private-friend stat hiding", async () => {
    const bobDuck: DuckCosmetics = {
      finish: "classic-gold",
      accessory: "crown",
      trail: "sparks",
    };

    await db.insert(users).values([
      {
        id: "user_alice",
        name: "AliceSecretName",
        email: "alice.secret@example.com",
        displayName: "AliceQuack",
        image: "https://avatars.example.com/alice.png",
        plan: "pro",
        role: "admin",
        profilePublic: true,
      },
      {
        id: "user_bob",
        name: "BobSecretName",
        email: "bob.secret@example.com",
        displayName: "BobQuack",
        image: "https://avatars.example.com/bob.png",
        plan: "pro",
        role: "admin",
        profilePublic: true,
      },
    ]);

    await db.insert(userPreferences).values({
      userId: "user_bob",
      visualSettings: {
        ...DEFAULT_VISUAL_SETTINGS,
        duck: bobDuck,
      },
      activeLayout: {
        presetId: "minimal",
        raceTrackPosition: "hidden",
        typingBoxWidth: "standard",
        sparklinePosition: "bottom",
        rivalDisplay: "inline-cursors",
        hudDensity: "compact",
      },
    });

    await settleMatchResult(db, {
      matchId: "bob_match_1",
      userId: "user_bob",
      mode: "single",
      roomType: "solo",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 1180,
      grossWpmTenths: 1200,
      accuracyBps: 9850,
      durationMs: 17_000,
      wordsTyped: 30,
    });

    // 1. Send request Alice -> Bob
    const sendRes = await sendFriendRequest(db, "user_alice", "user_bob");
    expect(sendRes).toEqual({ ok: true, status: "pending_sent" });
    expect(await getFriendRelationship(db, "user_alice", "user_bob")).toBe(
      "pending_sent",
    );
    expect(await getFriendRelationship(db, "user_bob", "user_alice")).toBe(
      "pending_received",
    );

    // 2. Requester Alice CANNOT accept her own sent request
    expect(await acceptFriendRequest(db, "user_alice", "user_bob")).toEqual({
      ok: false,
      error: "REQUEST_NOT_FOUND",
    });

    // 3. Check incoming/outgoing lists
    const alicePending = await getFriendsList(db, "user_alice");
    const bobPending = await getFriendsList(db, "user_bob");
    expect(() => FriendsListResponseSchema.parse(alicePending)).not.toThrow();
    expect(() => FriendsListResponseSchema.parse(bobPending)).not.toThrow();
    expect(alicePending.outgoing.map((r) => r.userId)).toEqual(["user_bob"]);
    expect(bobPending.incoming.map((r) => r.userId)).toEqual(["user_alice"]);

    // 4. Bob accepts
    expect(await acceptFriendRequest(db, "user_bob", "user_alice")).toEqual({
      ok: true,
      status: "accepted",
    });

    const aliceFriends = await getFriendsList(db, "user_alice");
    expect(aliceFriends.friends).toHaveLength(1);
    expect(aliceFriends.friends[0]).toMatchObject({
      userId: "user_bob",
      displayName: "BobQuack",
      duck: bobDuck,
      profilePublic: true,
      gamesPlayed: 1,
      avgWpmTenths: 1180,
      bestWpmTenths: 1180,
    });

    // Zero PII leakage check
    const serialized = JSON.stringify(aliceFriends);
    expect(serialized).not.toContain("bob.secret@example.com");
    expect(serialized).not.toContain("BobSecretName");
    expect(serialized).not.toContain("avatars.example.com");
    expect(serialized).not.toContain('"pro"');
    expect(serialized).not.toContain('"admin"');

    // 5. When Bob switches profilePublic = false, Alice's friend list hides all Bob stats
    await db
      .update(users)
      .set({ profilePublic: false })
      .where(eq(users.id, "user_bob"));

    const aliceFriendsAfterPrivate = await getFriendsList(db, "user_alice");
    expect(aliceFriendsAfterPrivate.friends[0]).toMatchObject({
      userId: "user_bob",
      displayName: "BobQuack",
      profilePublic: false,
      gamesPlayed: null,
      avgWpmTenths: null,
      bestWpmTenths: null,
    });

    // 6. Remove friendship
    expect(
      await removeFriendshipOrRequest(db, "user_alice", "user_bob"),
    ).toEqual({ status: "none" });
    expect(await getFriendRelationship(db, "user_alice", "user_bob")).toBe(
      "none",
    );
    expect((await getFriendsList(db, "user_alice")).friends).toHaveLength(0);
  });

  it("prevents enumeration on missing/private targets, auto-accepts mutual reverse requests, and enforces outgoing cap", async () => {
    await db.insert(users).values([
      {
        id: "u_alice",
        name: "Alice",
        email: "a@example.com",
        displayName: "Alice",
        profilePublic: true,
      },
      {
        id: "u_bob",
        name: "Bob",
        email: "b@example.com",
        displayName: "Bob",
        profilePublic: true,
      },
      {
        id: "u_private",
        name: "Priv",
        email: "p@example.com",
        displayName: "Priv",
        profilePublic: false,
      },
    ]);

    // Anti-enumeration: identical error for missing vs private user
    const missingRes = await sendFriendRequest(db, "u_alice", "u_does_not_exist");
    const privateRes = await sendFriendRequest(db, "u_alice", "u_private");
    expect(missingRes).toEqual({ ok: false, error: "PLAYER_NOT_FOUND" });
    expect(privateRes).toEqual(missingRes);

    // Mutual reverse request auto-accepts into single row
    expect(await sendFriendRequest(db, "u_alice", "u_bob")).toEqual({
      ok: true,
      status: "pending_sent",
    });
    expect(await sendFriendRequest(db, "u_bob", "u_alice")).toEqual({
      ok: true,
      status: "accepted",
    });
    const allRows = await db.select().from(friendships);
    expect(allRows).toHaveLength(1);
    expect(allRows[0]?.status).toBe("accepted");

    // Outgoing request cap enforcement
    const batchUsers = Array.from(
      { length: MAX_OUTGOING_REQUESTS_PER_USER + 1 },
      (_, i) => ({
        id: `target_${i}`,
        name: `Target${i}`,
        email: `t${i}@example.com`,
        displayName: `Target${i}`,
        profilePublic: true,
      }),
    );
    await db.insert(users).values(batchUsers);

    for (let i = 0; i < MAX_OUTGOING_REQUESTS_PER_USER; i++) {
      const r = await sendFriendRequest(db, "u_alice", `target_${i}`);
      expect(r).toEqual({ ok: true, status: "pending_sent" });
    }
    const capped = await sendFriendRequest(
      db,
      "u_alice",
      `target_${MAX_OUTGOING_REQUESTS_PER_USER}`,
    );
    expect(capped).toEqual({ ok: false, error: "PENDING_LIMIT_REACHED" });
  });
});
