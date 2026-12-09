import {
  DuckCosmeticsSchema,
  getDeterministicDuck,
  type DuckCosmetics,
  type FriendRelationshipStatus,
  type FriendRequestDto,
  type FriendsListResponse,
  type FriendSummaryDto,
  type VisualSettings,
} from "@typing-game/shared";
import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { resolveDisplayName } from "../lib/display-name";
import type { AppDatabase } from "./index";
import {
  friendships,
  leaderboardEntries,
  userPreferences,
  userStats,
  users,
} from "./schema";

export const MAX_FRIENDS_PER_USER = 100;
export const MAX_OUTGOING_REQUESTS_PER_USER = 50;

export function canonicalFriendPair(
  userA: string,
  userB: string,
): [string, string] {
  return userA < userB ? [userA, userB] : [userB, userA];
}

function extractDuckCosmetics(
  visualSettings: VisualSettings | null | undefined,
): DuckCosmetics | null {
  if (!visualSettings?.duck) {
    return null;
  }
  const parsed = DuckCosmeticsSchema.safeParse(visualSettings.duck);
  return parsed.success ? parsed.data : null;
}

async function countAcceptedFriends(
  tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
  userId: string,
): Promise<number> {
  const [row] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(friendships)
    .where(
      and(
        eq(friendships.status, "accepted"),
        or(
          eq(friendships.userLowId, userId),
          eq(friendships.userHighId, userId),
        ),
      ),
    );
  return Number(row?.count ?? 0);
}

async function countOutgoingRequests(
  tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
  userId: string,
): Promise<number> {
  const [row] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(friendships)
    .where(
      and(
        eq(friendships.status, "pending"),
        eq(friendships.requesterId, userId),
      ),
    );
  return Number(row?.count ?? 0);
}

/**
 * Fetches the authenticated user's accepted friends, incoming requests, and
 * outgoing requests using an explicit non-PII column allowlist. Private
 * friends (`profilePublic = false`) have all stats nulled out.
 */
export async function getFriendsList(
  db: AppDatabase,
  currentUserId: string,
): Promise<FriendsListResponse> {
  const rows = await db
    .select({
      userLowId: friendships.userLowId,
      userHighId: friendships.userHighId,
      requesterId: friendships.requesterId,
      status: friendships.status,
      createdAt: friendships.createdAt,
      updatedAt: friendships.updatedAt,
    })
    .from(friendships)
    .where(
      or(
        eq(friendships.userLowId, currentUserId),
        eq(friendships.userHighId, currentUserId),
      ),
    );

  if (rows.length === 0) {
    return { friends: [], incoming: [], outgoing: [] };
  }

  const otherIds = Array.from(
    new Set(
      rows.map((r) =>
        r.userLowId === currentUserId ? r.userHighId : r.userLowId,
      ),
    ),
  );

  const [userRows, prefRows, statsRows, bestWpmRows] = await Promise.all([
    db
      .select({
        id: users.id,
        displayName: users.displayName,
        name: users.name,
        profilePublic: users.profilePublic,
      })
      .from(users)
      .where(inArray(users.id, otherIds)),
    db
      .select({
        userId: userPreferences.userId,
        visualSettings: userPreferences.visualSettings,
      })
      .from(userPreferences)
      .where(inArray(userPreferences.userId, otherIds)),
    db
      .select({
        userId: userStats.userId,
        cleanGamesPlayed: userStats.cleanGamesPlayed,
        avgWpmTenths: userStats.avgWpmTenths,
      })
      .from(userStats)
      .where(inArray(userStats.userId, otherIds)),
    db
      .select({
        userId: leaderboardEntries.userId,
        bestWpmTenths: sql<number>`MAX(${leaderboardEntries.bestWpmTenths})::int`,
      })
      .from(leaderboardEntries)
      .where(inArray(leaderboardEntries.userId, otherIds))
      .groupBy(leaderboardEntries.userId),
  ]);

  const userMap = new Map(userRows.map((u) => [u.id, u]));
  const prefMap = new Map(prefRows.map((p) => [p.userId, p.visualSettings]));
  const statsMap = new Map(statsRows.map((s) => [s.userId, s]));
  const bestWpmMap = new Map(
    bestWpmRows.map((b) => [b.userId, Number(b.bestWpmTenths)]),
  );

  const friends: FriendSummaryDto[] = [];
  const incoming: FriendRequestDto[] = [];
  const outgoing: FriendRequestDto[] = [];

  for (const row of rows) {
    const otherId =
      row.userLowId === currentUserId ? row.userHighId : row.userLowId;
    const otherUser = userMap.get(otherId);
    if (!otherUser) {
      continue;
    }

    const displayName = resolveDisplayName(otherUser.displayName, otherUser.name);
    const duck =
      extractDuckCosmetics(prefMap.get(otherId)) ?? getDeterministicDuck(otherId);
    const profilePublic = Boolean(otherUser.profilePublic);

    if (row.status === "accepted") {
      const stats = statsMap.get(otherId);
      friends.push({
        userId: otherId,
        displayName,
        duck,
        profilePublic,
        gamesPlayed: profilePublic ? (stats?.cleanGamesPlayed ?? 0) : null,
        avgWpmTenths: profilePublic ? (stats?.avgWpmTenths ?? 0) : null,
        bestWpmTenths: profilePublic ? (bestWpmMap.get(otherId) ?? null) : null,
        since: row.updatedAt.toISOString(),
      });
    } else if (row.requesterId === currentUserId) {
      outgoing.push({
        userId: otherId,
        displayName,
        duck,
        profilePublic,
        createdAt: row.createdAt.toISOString(),
      });
    } else {
      incoming.push({
        userId: otherId,
        displayName,
        duck,
        profilePublic,
        createdAt: row.createdAt.toISOString(),
      });
    }
  }

  friends.sort((a, b) => {
    const byName = a.displayName.localeCompare(b.displayName, undefined, {
      sensitivity: "base",
    });
    return byName !== 0 ? byName : a.userId.localeCompare(b.userId);
  });

  incoming.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  outgoing.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return { friends, incoming, outgoing };
}

/**
 * Computes the authenticated user's friendship state toward `targetUserId`.
 */
export async function getFriendRelationship(
  db: AppDatabase,
  currentUserId: string,
  targetUserId: string,
): Promise<FriendRelationshipStatus> {
  if (currentUserId === targetUserId) {
    return "none";
  }

  const [low, high] = canonicalFriendPair(currentUserId, targetUserId);
  const [row] = await db
    .select({
      requesterId: friendships.requesterId,
      status: friendships.status,
    })
    .from(friendships)
    .where(
      and(eq(friendships.userLowId, low), eq(friendships.userHighId, high)),
    )
    .limit(1);

  if (!row) {
    return "none";
  }
  if (row.status === "accepted") {
    return "accepted";
  }
  return row.requesterId === currentUserId
    ? "pending_sent"
    : "pending_received";
}

export type SendFriendRequestResult =
  | { ok: true; status: FriendRelationshipStatus }
  | {
      ok: false;
      error:
        | "PLAYER_NOT_FOUND"
        | "FRIENDS_LIMIT_REACHED"
        | "PENDING_LIMIT_REACHED";
    };

/**
 * Sends a friend request to `targetUserId` (or auto-accepts a mutual reverse
 * request). Returns `PLAYER_NOT_FOUND` for both missing and private targets to
 * prevent account enumeration.
 */
export async function sendFriendRequest(
  db: AppDatabase,
  currentUserId: string,
  targetUserId: string,
  now: Date = new Date(),
): Promise<SendFriendRequestResult> {
  const [low, high] = canonicalFriendPair(currentUserId, targetUserId);

  return db.transaction(async (tx) => {
    // Lock both user rows in canonical order to serialize concurrent friend mutations.
    const lockedUsers = await tx
      .select({
        id: users.id,
        profilePublic: users.profilePublic,
      })
      .from(users)
      .where(inArray(users.id, [low, high]))
      .orderBy(asc(users.id))
      .for("update");

    const targetRow = lockedUsers.find((u) => u.id === targetUserId);
    if (!targetRow || !targetRow.profilePublic) {
      return { ok: false, error: "PLAYER_NOT_FOUND" };
    }

    const [existing] = await tx
      .select({
        requesterId: friendships.requesterId,
        status: friendships.status,
      })
      .from(friendships)
      .where(
        and(eq(friendships.userLowId, low), eq(friendships.userHighId, high)),
      )
      .limit(1);

    if (existing) {
      if (existing.status === "accepted") {
        return { ok: true, status: "accepted" };
      }
      if (existing.requesterId === currentUserId) {
        return { ok: true, status: "pending_sent" };
      }

      // Mutual reverse request: accept atomically if both are under friend cap.
      const [currentCount, targetCount] = await Promise.all([
        countAcceptedFriends(tx, currentUserId),
        countAcceptedFriends(tx, targetUserId),
      ]);
      if (
        currentCount >= MAX_FRIENDS_PER_USER ||
        targetCount >= MAX_FRIENDS_PER_USER
      ) {
        return { ok: false, error: "FRIENDS_LIMIT_REACHED" };
      }

      await tx
        .update(friendships)
        .set({
          status: "accepted",
          updatedAt: now,
        })
        .where(
          and(eq(friendships.userLowId, low), eq(friendships.userHighId, high)),
        );
      return { ok: true, status: "accepted" };
    }

    const [acceptedCount, outgoingCount] = await Promise.all([
      countAcceptedFriends(tx, currentUserId),
      countOutgoingRequests(tx, currentUserId),
    ]);

    if (acceptedCount >= MAX_FRIENDS_PER_USER) {
      return { ok: false, error: "FRIENDS_LIMIT_REACHED" };
    }
    if (outgoingCount >= MAX_OUTGOING_REQUESTS_PER_USER) {
      return { ok: false, error: "PENDING_LIMIT_REACHED" };
    }

    const inserted = await tx
      .insert(friendships)
      .values({
        userLowId: low,
        userHighId: high,
        requesterId: currentUserId,
        status: "pending",
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing({
        target: [friendships.userLowId, friendships.userHighId],
      })
      .returning({ status: friendships.status });

    if (inserted.length === 0) {
      const [raceRow] = await tx
        .select({
          requesterId: friendships.requesterId,
          status: friendships.status,
        })
        .from(friendships)
        .where(
          and(
            eq(friendships.userLowId, low),
            eq(friendships.userHighId, high),
          ),
        )
        .limit(1);

      if (!raceRow) {
        return { ok: true, status: "none" };
      }
      if (raceRow.status === "accepted") {
        return { ok: true, status: "accepted" };
      }
      return {
        ok: true,
        status:
          raceRow.requesterId === currentUserId
            ? "pending_sent"
            : "pending_received",
      };
    }

    return { ok: true, status: "pending_sent" };
  });
}

export type AcceptFriendRequestResult =
  | { ok: true; status: "accepted" }
  | { ok: false; error: "REQUEST_NOT_FOUND" | "FRIENDS_LIMIT_REACHED" };

/**
 * Accepts an incoming pending friend request sent by `requesterUserId`.
 * Rejects attempts by a requester to accept their own outgoing request.
 */
export async function acceptFriendRequest(
  db: AppDatabase,
  currentUserId: string,
  requesterUserId: string,
  now: Date = new Date(),
): Promise<AcceptFriendRequestResult> {
  if (currentUserId === requesterUserId) {
    return { ok: false, error: "REQUEST_NOT_FOUND" };
  }

  const [low, high] = canonicalFriendPair(currentUserId, requesterUserId);

  return db.transaction(async (tx) => {
    await tx
      .select({ id: users.id })
      .from(users)
      .where(inArray(users.id, [low, high]))
      .orderBy(asc(users.id))
      .for("update");

    const [existing] = await tx
      .select({
        requesterId: friendships.requesterId,
        status: friendships.status,
      })
      .from(friendships)
      .where(
        and(
          eq(friendships.userLowId, low),
          eq(friendships.userHighId, high),
          eq(friendships.status, "pending"),
          eq(friendships.requesterId, requesterUserId),
        ),
      )
      .limit(1);

    if (!existing) {
      return { ok: false, error: "REQUEST_NOT_FOUND" };
    }

    const [currentCount, requesterCount] = await Promise.all([
      countAcceptedFriends(tx, currentUserId),
      countAcceptedFriends(tx, requesterUserId),
    ]);
    if (
      currentCount >= MAX_FRIENDS_PER_USER ||
      requesterCount >= MAX_FRIENDS_PER_USER
    ) {
      return { ok: false, error: "FRIENDS_LIMIT_REACHED" };
    }

    await tx
      .update(friendships)
      .set({
        status: "accepted",
        updatedAt: now,
      })
      .where(
        and(eq(friendships.userLowId, low), eq(friendships.userHighId, high)),
      );

    return { ok: true, status: "accepted" };
  });
}

/**
 * Deletes any friendship or pending request between `currentUserId` and `otherUserId`.
 */
export async function removeFriendshipOrRequest(
  db: AppDatabase,
  currentUserId: string,
  otherUserId: string,
): Promise<{ status: "none" }> {
  if (currentUserId === otherUserId) {
    return { status: "none" };
  }
  const [low, high] = canonicalFriendPair(currentUserId, otherUserId);
  await db
    .delete(friendships)
    .where(
      and(eq(friendships.userLowId, low), eq(friendships.userHighId, high)),
    );
  return { status: "none" };
}
