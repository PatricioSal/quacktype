import {
  InternalSettlementRequestSchema,
  MAX_PLAUSIBLE_WPM_TENTHS,
  MIN_RANKED_ACCURACY_BPS,
  verifySettlementSignature,
  type InternalSettlementResponse,
  type InternalSettlementResultItem,
} from "@typing-game/shared";
import { inArray } from "drizzle-orm";
import type { AppDatabase } from "../db";
import { users } from "../db/schema";
import { settleMatchResult } from "../db/settlement";
import { resolveServiceSecret } from "./request-guards";

export type InternalSettlementEnv = Readonly<
  Record<string, string | undefined>
>;

export interface MultiplayerSettlementInput {
  rawBody: string;
  timestampHeader: string | null;
  signatureHeader: string | null;
}

export interface MultiplayerSettlementDeps {
  db: AppDatabase | null;
  settlementSecret: string | null | undefined;
  nowMs?: number;
}

export type MultiplayerSettlementServiceResult =
  | { status: 200; body: InternalSettlementResponse }
  | { status: 400 | 401 | 503; body: { error: string } };

function isForeignKeyViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const pgError = error as { code?: unknown; cause?: unknown };
  if (pgError.code === "23503") {
    return true;
  }
  if (typeof pgError.cause === "object" && pgError.cause !== null) {
    return (pgError.cause as { code?: unknown }).code === "23503";
  }
  return false;
}

/**
 * Resolves the shared HMAC secret used to authenticate internal settlement requests from RoomDO.
 */
export function getInternalSettlementSecret(
  env: InternalSettlementEnv = process.env,
): string | null {
  return resolveServiceSecret(
    env.INTERNAL_SETTLEMENT_SECRET,
    env.NODE_ENV ?? process.env.NODE_ENV,
  );
}

/**
 * Verifies an HMAC-signed multiplayer settlement batch and persists per-user match results.
 */
export async function handleMultiplayerSettlement(
  input: MultiplayerSettlementInput,
  deps: MultiplayerSettlementDeps,
): Promise<MultiplayerSettlementServiceResult> {
  const settlementSecret = resolveServiceSecret(deps.settlementSecret);
  if (!settlementSecret) {
    return { status: 503, body: { error: "SETTLEMENT_NOT_CONFIGURED" } };
  }

  const signatureCheck = await verifySettlementSignature(
    input.rawBody,
    input.timestampHeader,
    input.signatureHeader,
    settlementSecret,
    deps.nowMs,
  );
  if (!signatureCheck.valid) {
    return { status: 401, body: { error: signatureCheck.reason } };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(input.rawBody);
  } catch {
    return { status: 400, body: { error: "INVALID_JSON" } };
  }

  const parsedRequest = InternalSettlementRequestSchema.safeParse(parsedJson);
  if (!parsedRequest.success) {
    return { status: 400, body: { error: "INVALID_REQUEST" } };
  }

  if (!deps.db) {
    return { status: 503, body: { error: "DATABASE_NOT_CONFIGURED" } };
  }

  const payload = parsedRequest.data;
  const achievedAt =
    deps.nowMs !== undefined ? new Date(Math.trunc(deps.nowMs)) : new Date();
  const totalPlayerCount =
    payload.humanPlayerCount + (payload.pacerBotEnabled ? 1 : 0);

  const uniqueUserIds = Array.from(
    new Set(payload.results.map((player) => player.userId)),
  );
  const existingUserRows = await deps.db
    .select({ id: users.id })
    .from(users)
    .where(inArray(users.id, uniqueUserIds));
  const existingUserIds = new Set(existingUserRows.map((row) => row.id));

  const results: InternalSettlementResultItem[] = [];
  let settledCount = 0;

  for (const player of payload.results) {
    const flagged = player.wpmTenths > MAX_PLAUSIBLE_WPM_TENTHS;
    const flagReason = flagged ? "IMPLAUSIBLE_WPM" : null;
    const flaggedAheadCount =
      !flagged && player.placement !== null
        ? payload.results.filter(
            (other) =>
              other.wpmTenths > MAX_PLAUSIBLE_WPM_TENTHS &&
              other.placement !== null &&
              other.placement < player.placement!,
          ).length
        : 0;
    const effectivePlacement =
      player.placement !== null
        ? Math.max(1, player.placement - flaggedAheadCount)
        : null;
    const isRanked =
      payload.humanPlayerCount >= 2 &&
      !payload.pacerBotEnabled &&
      !flagged &&
      player.accuracyBps >= MIN_RANKED_ACCURACY_BPS;

    if (!existingUserIds.has(player.userId)) {
      results.push({
        userId: player.userId,
        settled: false,
        alreadySettled: false,
        isNewPersonalBest: false,
        isRanked,
        flagged,
        skippedReason: "USER_NOT_FOUND",
      });
      continue;
    }

    try {
      const outcome = await settleMatchResult(deps.db, {
        matchId: `${payload.matchId}:${player.userId}`,
        userId: player.userId,
        mode: "multiplayer",
        roomType: payload.roomType,
        difficulty: payload.difficulty,
        isRanked,
        wpmTenths: player.wpmTenths,
        grossWpmTenths: player.grossWpmTenths,
        accuracyBps: player.accuracyBps,
        durationMs: player.durationMs,
        wordsTyped: player.wordsTyped,
        placement: effectivePlacement,
        playerCount: totalPlayerCount,
        flagged,
        flagReason,
        telemetrySummary: player.telemetrySummary ?? null,
        achievedAt,
      });

      settledCount += 1;
      results.push({
        userId: player.userId,
        settled: true,
        alreadySettled: outcome.alreadySettled,
        isNewPersonalBest: outcome.isNewPersonalBest,
        isRanked: outcome.isRanked,
        flagged: outcome.flagged,
        skippedReason: null,
      });
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        results.push({
          userId: player.userId,
          settled: false,
          alreadySettled: false,
          isNewPersonalBest: false,
          isRanked,
          flagged,
          skippedReason: "USER_NOT_FOUND",
        });
        continue;
      }
      throw error;
    }
  }

  return {
    status: 200,
    body: {
      matchId: payload.matchId,
      settledCount,
      results,
    },
  };
}
