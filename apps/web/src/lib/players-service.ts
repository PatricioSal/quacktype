import {
  PlayerSearchQuerySchema,
  PublicPlayerIdSchema,
  type PlayerSearchResponse,
  type PublicPlayerProfileResponse,
} from "@typing-game/shared";
import type { AppDatabase } from "../db";
import { getPublicPlayerProfile, searchPublicPlayers } from "../db/settlement";

export interface PlayersServiceDeps {
  db: AppDatabase | null;
}

export type PlayerSearchQueryInput =
  | URLSearchParams
  | Record<string, string | undefined>;

export type PlayerSearchServiceResult =
  | {
      status: 200;
      body: PlayerSearchResponse;
      headers?: Record<string, string>;
    }
  | {
      status: 400;
      body: { error: "INVALID_QUERY" };
      headers?: Record<string, string>;
    };

export type PublicPlayerServiceResult =
  | {
      status: 200;
      body: PublicPlayerProfileResponse;
    }
  | {
      status: 400 | 404 | 503;
      body: {
        error:
          | "INVALID_PLAYER_ID"
          | "PLAYER_NOT_FOUND"
          | "DATABASE_NOT_CONFIGURED";
      };
    };

function extractSearchQueryInput(
  searchParams: PlayerSearchQueryInput,
): Record<string, string | undefined> {
  if (searchParams instanceof URLSearchParams) {
    return {
      q: searchParams.get("q") ?? undefined,
      limit: searchParams.get("limit") ?? undefined,
    };
  }
  return searchParams;
}

/**
 * Validates search query parameters and searches public player accounts.
 * Degrades gracefully to an empty 200 PlayerSearchResponse when `db` is null.
 */
export async function handleSearchPlayers(
  searchParams: PlayerSearchQueryInput,
  deps: PlayersServiceDeps,
): Promise<PlayerSearchServiceResult> {
  const parsed = PlayerSearchQuerySchema.safeParse(
    extractSearchQueryInput(searchParams),
  );
  if (!parsed.success) {
    return { status: 400, body: { error: "INVALID_QUERY" } };
  }

  const { q, limit } = parsed.data;

  if (!deps.db) {
    return {
      status: 200,
      body: {
        query: q,
        players: [],
      },
      headers: {
        "X-Players-Storage": "unconfigured",
      },
    };
  }

  const body = await searchPublicPlayers(deps.db, { query: q, limit });
  return { status: 200, body };
}

/**
 * Validates the requested player ID and returns a privacy-hardened public
 * profile, or an identical 404 PLAYER_NOT_FOUND for both missing and private
 * accounts (anti-enumeration).
 */
export async function handleGetPublicPlayer(
  rawUserId: string,
  deps: PlayersServiceDeps,
): Promise<PublicPlayerServiceResult> {
  const parsedId = PublicPlayerIdSchema.safeParse(rawUserId);
  if (!parsedId.success) {
    return { status: 400, body: { error: "INVALID_PLAYER_ID" } };
  }

  if (!deps.db) {
    return { status: 503, body: { error: "DATABASE_NOT_CONFIGURED" } };
  }

  const profile = await getPublicPlayerProfile(deps.db, parsedId.data);
  if (!profile) {
    return { status: 404, body: { error: "PLAYER_NOT_FOUND" } };
  }

  return { status: 200, body: profile };
}
