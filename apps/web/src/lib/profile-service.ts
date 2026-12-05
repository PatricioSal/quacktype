import type { ProfileResponse } from "@typing-game/shared";
import type { AppDatabase } from "../db";
import { getUserProfile } from "../db/settlement";
import type { AuthenticatedUser } from "./session";

export type ProfileSessionIdentity = Pick<AuthenticatedUser, "id">;

export interface ProfileServiceDeps {
  db: AppDatabase | null;
  session: ProfileSessionIdentity | null;
}

export type ProfileServiceResult =
  | { status: 200; body: ProfileResponse }
  | {
      status: 401 | 404 | 503;
      body: {
        error: "UNAUTHORIZED" | "USER_NOT_FOUND" | "DATABASE_NOT_CONFIGURED";
      };
    };

/**
 * Fetches the authenticated user's profile, lifetime stats, personal bests,
 * and rolling 25-match history from Postgres.
 */
export async function handleGetProfile(
  deps: ProfileServiceDeps,
): Promise<ProfileServiceResult> {
  if (!deps.session) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }

  if (!deps.db) {
    return { status: 503, body: { error: "DATABASE_NOT_CONFIGURED" } };
  }

  const profile = await getUserProfile(deps.db, deps.session.id);
  if (!profile) {
    return { status: 404, body: { error: "USER_NOT_FOUND" } };
  }

  return { status: 200, body: profile };
}
