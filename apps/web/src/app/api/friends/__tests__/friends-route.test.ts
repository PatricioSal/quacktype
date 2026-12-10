// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { FriendsListResponseSchema } from "@typing-game/shared";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppDatabase } from "@/db";
import { schema, users } from "@/db/schema";
import {
  handleAcceptFriendRequest,
  handleGetFriendRelationship,
  handleGetFriendsList,
  handleRemoveFriendship,
  handleSendFriendRequest,
} from "@/lib/friends-service";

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

describe("Friends API service (/api/friends, PGlite)", () => {
  let client: PGlite;
  let db: AppDatabase;

  beforeEach(async () => {
    client = new PGlite();
    await applyGeneratedMigrations(client);
    db = drizzle(client, { schema }) as unknown as AppDatabase;

    await db.insert(users).values([
      {
        id: "user_alice",
        name: "Alice",
        email: "alice@example.com",
        displayName: "Alice",
        profilePublic: true,
      },
      {
        id: "user_bob",
        name: "Bob",
        email: "bob@example.com",
        displayName: "Bob",
        profilePublic: true,
      },
      {
        id: "user_priv",
        name: "Private",
        email: "priv@example.com",
        displayName: "PrivateUser",
        profilePublic: false,
      },
    ]);
  });

  afterEach(async () => {
    await client.close();
  });

  it("rejects unauthenticated requests with 401 and invalid inputs with 400", async () => {
    expect(await handleGetFriendsList({ db, session: null })).toEqual({
      status: 401,
      body: { error: "UNAUTHORIZED" },
    });
    expect(
      await handleSendFriendRequest(
        { targetUserId: "user_bob" },
        { db, session: null },
      ),
    ).toEqual({
      status: 401,
      body: { error: "UNAUTHORIZED" },
    });
    expect(
      await handleSendFriendRequest(
        { targetUserId: "user_alice" },
        { db, session: { id: "user_alice" } },
      ),
    ).toEqual({
      status: 400,
      body: { error: "CANNOT_FRIEND_SELF" },
    });
    expect(
      await handleGetFriendRelationship("bad/id", {
        db,
        session: { id: "user_alice" },
      }),
    ).toEqual({
      status: 400,
      body: { error: "INVALID_PLAYER_ID" },
    });
    expect(
      await handleAcceptFriendRequest(
        "user_bob",
        { action: "decline" },
        { db, session: { id: "user_alice" } },
      ),
    ).toEqual({
      status: 400,
      body: { error: "INVALID_REQUEST" },
    });
  });

  it("returns identical 404 PLAYER_NOT_FOUND for missing vs private targets and completes send/accept/status/delete flow", async () => {
    const missingRes = await handleSendFriendRequest(
      { targetUserId: "user_missing" },
      { db, session: { id: "user_alice" } },
    );
    const privRes = await handleSendFriendRequest(
      { targetUserId: "user_priv" },
      { db, session: { id: "user_alice" } },
    );
    expect(missingRes).toEqual({
      status: 404,
      body: { error: "PLAYER_NOT_FOUND" },
    });
    expect(privRes).toEqual(missingRes);

    // Send Alice -> Bob
    expect(
      await handleSendFriendRequest(
        { targetUserId: "user_bob" },
        { db, session: { id: "user_alice" } },
      ),
    ).toEqual({
      status: 200,
      body: { userId: "user_bob", status: "pending_sent" },
    });

    expect(
      await handleGetFriendRelationship("user_bob", {
        db,
        session: { id: "user_alice" },
      }),
    ).toEqual({
      status: 200,
      body: { userId: "user_bob", status: "pending_sent" },
    });

    // Accept by Bob
    expect(
      await handleAcceptFriendRequest(
        "user_alice",
        { action: "accept" },
        { db, session: { id: "user_bob" } },
      ),
    ).toEqual({
      status: 200,
      body: { userId: "user_alice", status: "accepted" },
    });

    const listRes = await handleGetFriendsList({
      db,
      session: { id: "user_alice" },
    });
    expect(listRes.status).toBe(200);
    if (listRes.status === 200) {
      expect(() => FriendsListResponseSchema.parse(listRes.body)).not.toThrow();
      expect(listRes.body.friends.map((f) => f.userId)).toEqual(["user_bob"]);
    }

    // Remove by Alice
    expect(
      await handleRemoveFriendship("user_bob", {
        db,
        session: { id: "user_alice" },
      }),
    ).toEqual({
      status: 200,
      body: { userId: "user_bob", status: "none" },
    });
  });
});
