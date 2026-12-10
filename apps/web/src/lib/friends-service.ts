import {
  FriendRequestCreateSchema,
  FriendRequestUpdateSchema,
  PublicPlayerIdSchema,
  type FriendRelationshipResponse,
  type FriendsListResponse,
} from "@typing-game/shared";
import type { AppDatabase } from "../db";
import {
  acceptFriendRequest,
  getFriendRelationship,
  getFriendsList,
  removeFriendshipOrRequest,
  sendFriendRequest,
} from "../db/friends";
import type { AuthenticatedUser } from "./session";

export type FriendsSessionIdentity = Pick<AuthenticatedUser, "id">;

export interface FriendsServiceDeps {
  db: AppDatabase | null;
  session: FriendsSessionIdentity | null;
  now?: Date;
}

export type FriendsListServiceResult =
  | { status: 200; body: FriendsListResponse }
  | {
      status: 401 | 503;
      body: { error: "UNAUTHORIZED" | "DATABASE_NOT_CONFIGURED" };
    };

export type FriendRelationshipServiceResult =
  | { status: 200; body: FriendRelationshipResponse }
  | {
      status: 400 | 401 | 404 | 409 | 503;
      body: {
        error:
          | "UNAUTHORIZED"
          | "DATABASE_NOT_CONFIGURED"
          | "INVALID_PLAYER_ID"
          | "INVALID_REQUEST"
          | "CANNOT_FRIEND_SELF"
          | "PLAYER_NOT_FOUND"
          | "REQUEST_NOT_FOUND"
          | "FRIENDS_LIMIT_REACHED"
          | "PENDING_LIMIT_REACHED";
      };
    };

export async function handleGetFriendsList(
  deps: FriendsServiceDeps,
): Promise<FriendsListServiceResult> {
  if (!deps.session) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }
  if (!deps.db) {
    return { status: 503, body: { error: "DATABASE_NOT_CONFIGURED" } };
  }

  const list = await getFriendsList(deps.db, deps.session.id);
  return { status: 200, body: list };
}

export async function handleGetFriendRelationship(
  rawTargetUserId: string,
  deps: FriendsServiceDeps,
): Promise<FriendRelationshipServiceResult> {
  if (!deps.session) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }
  const parsedId = PublicPlayerIdSchema.safeParse(rawTargetUserId);
  if (!parsedId.success) {
    return { status: 400, body: { error: "INVALID_PLAYER_ID" } };
  }
  if (!deps.db) {
    return { status: 503, body: { error: "DATABASE_NOT_CONFIGURED" } };
  }

  const status = await getFriendRelationship(
    deps.db,
    deps.session.id,
    parsedId.data,
  );
  return { status: 200, body: { userId: parsedId.data, status } };
}

export async function handleSendFriendRequest(
  rawBody: unknown,
  deps: FriendsServiceDeps,
): Promise<FriendRelationshipServiceResult> {
  if (!deps.session) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }
  const parsedBody = FriendRequestCreateSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return { status: 400, body: { error: "INVALID_REQUEST" } };
  }

  const targetUserId = parsedBody.data.targetUserId;
  if (targetUserId === deps.session.id) {
    return { status: 400, body: { error: "CANNOT_FRIEND_SELF" } };
  }
  if (!deps.db) {
    return { status: 503, body: { error: "DATABASE_NOT_CONFIGURED" } };
  }

  const outcome = await sendFriendRequest(
    deps.db,
    deps.session.id,
    targetUserId,
    deps.now,
  );
  if (!outcome.ok) {
    const status = outcome.error === "PLAYER_NOT_FOUND" ? 404 : 409;
    return { status, body: { error: outcome.error } };
  }

  return {
    status: 200,
    body: { userId: targetUserId, status: outcome.status },
  };
}

export async function handleAcceptFriendRequest(
  rawRequesterUserId: string,
  rawBody: unknown,
  deps: FriendsServiceDeps,
): Promise<FriendRelationshipServiceResult> {
  if (!deps.session) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }
  const parsedId = PublicPlayerIdSchema.safeParse(rawRequesterUserId);
  if (!parsedId.success) {
    return { status: 400, body: { error: "INVALID_PLAYER_ID" } };
  }
  const parsedBody = FriendRequestUpdateSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return { status: 400, body: { error: "INVALID_REQUEST" } };
  }
  if (!deps.db) {
    return { status: 503, body: { error: "DATABASE_NOT_CONFIGURED" } };
  }

  const outcome = await acceptFriendRequest(
    deps.db,
    deps.session.id,
    parsedId.data,
    deps.now,
  );
  if (!outcome.ok) {
    const status = outcome.error === "REQUEST_NOT_FOUND" ? 404 : 409;
    return { status, body: { error: outcome.error } };
  }

  return {
    status: 200,
    body: { userId: parsedId.data, status: outcome.status },
  };
}

export async function handleRemoveFriendship(
  rawOtherUserId: string,
  deps: FriendsServiceDeps,
): Promise<FriendRelationshipServiceResult> {
  if (!deps.session) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }
  const parsedId = PublicPlayerIdSchema.safeParse(rawOtherUserId);
  if (!parsedId.success) {
    return { status: 400, body: { error: "INVALID_PLAYER_ID" } };
  }
  if (!deps.db) {
    return { status: 503, body: { error: "DATABASE_NOT_CONFIGURED" } };
  }

  const outcome = await removeFriendshipOrRequest(
    deps.db,
    deps.session.id,
    parsedId.data,
  );
  return {
    status: 200,
    body: { userId: parsedId.data, status: outcome.status },
  };
}
