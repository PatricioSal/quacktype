import {
  LeaderboardQuerySchema,
  type LeaderboardResponse,
} from "@typing-game/shared";
import type { AppDatabase } from "../db";
import { getLeaderboard } from "../db/settlement";
import type { AuthenticatedUser } from "./session";

export type LeaderboardSessionIdentity = Pick<AuthenticatedUser, "id">;

export interface LeaderboardServiceDeps {
  db: AppDatabase | null;
  session: LeaderboardSessionIdentity | null;
}

export type LeaderboardServiceResult =
  | {
      status: 200;
      body: LeaderboardResponse;
      headers?: Record<string, string>;
    }
  | {
      status: 400;
      body: { error: string };
      headers?: Record<string, string>;
    };

export type LeaderboardQueryInput =
  | URLSearchParams
  | Record<string, string | undefined>;

function extractQueryInput(
  searchParams: LeaderboardQueryInput,
): Record<string, string | undefined> {
  if (searchParams instanceof URLSearchParams) {
    return {
      difficulty: searchParams.get("difficulty") ?? undefined,
      mode: searchParams.get("mode") ?? undefined,
      limit: searchParams.get("limit") ?? undefined,
    };
  }
  return searchParams;
}

/**
 * Validates leaderboard query params and fetches ranked personal bests.
 * Degrades gracefully to an empty 200 LeaderboardResponse when `db` is null.
 */
export async function handleGetLeaderboard(
  searchParams: LeaderboardQueryInput,
  deps: LeaderboardServiceDeps,
): Promise<LeaderboardServiceResult> {
  const parsed = LeaderboardQuerySchema.safeParse(
    extractQueryInput(searchParams),
  );
  if (!parsed.success) {
    return { status: 400, body: { error: "INVALID_QUERY" } };
  }

  const { difficulty, mode, limit } = parsed.data;

  if (!deps.db) {
    return {
      status: 200,
      body: {
        difficulty,
        mode,
        entries: [],
        totalPlayers: 0,
        currentUserRank: null,
        currentUserEntry: null,
      },
      headers: {
        "X-Leaderboard-Storage": "unconfigured",
      },
    };
  }

  const response = await getLeaderboard(deps.db, {
    difficulty,
    mode,
    limit,
    currentUserId: deps.session?.id ?? null,
  });

  return {
    status: 200,
    body: response,
  };
}
