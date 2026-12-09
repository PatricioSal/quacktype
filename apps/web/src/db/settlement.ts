import {
  DuckCosmeticsSchema,
  type Difficulty,
  type DuckCosmetics,
  type LeaderboardEntryDto,
  type LeaderboardResponse,
  type MatchMode,
  type ProfileResponse,
  type RoomType,
  type TelemetrySummary,
  type VisualSettings,
} from "@typing-game/shared";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  lt,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import type { AppDatabase } from "./index";
import { resolveDisplayName } from "../lib/display-name";
import {
  leaderboardEntries,
  recentMatches,
  userPreferences,
  userStats,
  users,
} from "./schema";

function extractDuckCosmetics(
  visualSettings: VisualSettings | null | undefined,
): DuckCosmetics | null {
  if (!visualSettings?.duck) {
    return null;
  }
  const parsed = DuckCosmeticsSchema.safeParse(visualSettings.duck);
  return parsed.success ? parsed.data : null;
}

export const MAX_RECENT_MATCHES_PER_USER = 25;

export type SettleMatchInput = {
  matchId: string;
  userId: string;
  mode: MatchMode;
  roomType: RoomType;
  difficulty: Difficulty;
  isRanked: boolean;
  wpmTenths: number;
  grossWpmTenths: number;
  accuracyBps: number;
  durationMs: number;
  wordsTyped: number;
  placement?: number | null;
  playerCount?: number;
  flagged?: boolean;
  flagReason?: string | null;
  telemetrySummary?: TelemetrySummary | null;
  achievedAt?: Date;
};

export type SettleMatchOutput = {
  alreadySettled: boolean;
  isNewPersonalBest: boolean;
  isRanked: boolean;
  flagged: boolean;
  matchId: string;
};

export async function settleMatchResult(
  db: AppDatabase,
  input: SettleMatchInput,
): Promise<SettleMatchOutput> {
  const flagged = Boolean(input.flagged);
  const effectiveIsRanked = Boolean(input.isRanked) && !flagged;
  const achievedAt = input.achievedAt ?? new Date();
  const placement = input.placement ?? null;
  const playerCount = Math.max(1, Math.trunc(input.playerCount ?? 1));
  const wordsTyped = Math.max(0, Math.round(input.wordsTyped));
  const isMultiplayerWin =
    input.mode === "multiplayer" &&
    input.roomType === "public" &&
    placement === 1 &&
    effectiveIsRanked;
  const winIncrement = isMultiplayerWin ? 1 : 0;

  return db.transaction(async (tx) => {
    // 0. Serialize concurrent settlements for the same user under READ COMMITTED
    await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, input.userId))
      .for("update");

    // 1. Atomic idempotency check + insert into rolling recent_matches
    const insertedMatches = await tx
      .insert(recentMatches)
      .values({
        id: input.matchId,
        userId: input.userId,
        mode: input.mode,
        roomType: input.roomType,
        difficulty: input.difficulty,
        isRanked: effectiveIsRanked,
        wpmTenths: input.wpmTenths,
        grossWpmTenths: input.grossWpmTenths,
        accuracyBps: input.accuracyBps,
        durationMs: input.durationMs,
        placement,
        playerCount,
        flagged,
        flagReason: input.flagReason ?? null,
        telemetrySummary: input.telemetrySummary ?? null,
        createdAt: achievedAt,
      })
      .onConflictDoNothing({ target: recentMatches.id })
      .returning({ id: recentMatches.id });

    if (insertedMatches.length === 0) {
      return {
        alreadySettled: true,
        isNewPersonalBest: false,
        isRanked: effectiveIsRanked,
        flagged,
        matchId: input.matchId,
      };
    }

    // 2. Upsert constant-size user_stats lifetime rollup with incremental running average
    // Flagged runs count toward gamesPlayed but never skew cleanGamesPlayed, avgWpmTenths, or totalWordsTyped.
    const statsWordsIncrement = flagged ? 0 : wordsTyped;
    const initialAvgWpmTenths = flagged ? 0 : input.wpmTenths;
    await tx
      .insert(userStats)
      .values({
        userId: input.userId,
        gamesPlayed: 1,
        cleanGamesPlayed: flagged ? 0 : 1,
        multiplayerWins: winIncrement,
        totalWordsTyped: statsWordsIncrement,
        avgWpmTenths: initialAvgWpmTenths,
        updatedAt: achievedAt,
      })
      .onConflictDoUpdate({
        target: userStats.userId,
        set: flagged
          ? {
              gamesPlayed: sql`${userStats.gamesPlayed} + 1`,
              updatedAt: achievedAt,
            }
          : {
              gamesPlayed: sql`${userStats.gamesPlayed} + 1`,
              cleanGamesPlayed: sql`${userStats.cleanGamesPlayed} + 1`,
              multiplayerWins: sql`${userStats.multiplayerWins} + ${winIncrement}`,
              totalWordsTyped: sql`${userStats.totalWordsTyped} + ${wordsTyped}`,
              avgWpmTenths: sql`ROUND(((${userStats.avgWpmTenths}::bigint * ${userStats.cleanGamesPlayed}::bigint) + ${input.wpmTenths}::bigint)::numeric / (${userStats.cleanGamesPlayed} + 1))::integer`,
              updatedAt: achievedAt,
            },
      });

    // 3. Prune recent_matches to keep at most 25 newest rows for this user
    const newestIdsSubquery = tx
      .select({ id: recentMatches.id })
      .from(recentMatches)
      .where(eq(recentMatches.userId, input.userId))
      .orderBy(desc(recentMatches.createdAt), desc(recentMatches.id))
      .limit(MAX_RECENT_MATCHES_PER_USER);

    await tx
      .delete(recentMatches)
      .where(
        and(
          eq(recentMatches.userId, input.userId),
          notInArray(recentMatches.id, newestIdsSubquery),
        ),
      );

    // 4. Atomically upsert Personal Best ONLY when ranked & unflagged, and ONLY if strictly faster
    let isNewPersonalBest = false;
    if (effectiveIsRanked) {
      const upsertedPb = await tx
        .insert(leaderboardEntries)
        .values({
          userId: input.userId,
          difficulty: input.difficulty,
          mode: input.mode,
          bestWpmTenths: input.wpmTenths,
          accuracyBps: input.accuracyBps,
          matchId: input.matchId,
          achievedAt,
        })
        .onConflictDoUpdate({
          target: [
            leaderboardEntries.userId,
            leaderboardEntries.difficulty,
            leaderboardEntries.mode,
          ],
          set: {
            bestWpmTenths: sql`excluded.best_wpm_tenths`,
            accuracyBps: sql`excluded.accuracy_bps`,
            matchId: sql`excluded.match_id`,
            achievedAt: sql`excluded.achieved_at`,
          },
          setWhere: sql`excluded.best_wpm_tenths > ${leaderboardEntries.bestWpmTenths}`,
        })
        .returning({ matchId: leaderboardEntries.matchId });

      isNewPersonalBest = upsertedPb.length > 0;
    }

    return {
      alreadySettled: false,
      isNewPersonalBest,
      isRanked: effectiveIsRanked,
      flagged,
      matchId: input.matchId,
    };
  });
}

export async function getLeaderboard(
  db: AppDatabase,
  params: {
    difficulty: Difficulty;
    mode: MatchMode;
    limit: number;
    currentUserId?: string | null;
  },
): Promise<LeaderboardResponse> {
  const safeLimit = Math.max(1, Math.min(100, Math.trunc(params.limit)));

  const bucketFilter = and(
    eq(leaderboardEntries.difficulty, params.difficulty),
    eq(leaderboardEntries.mode, params.mode),
  );

  const [topRows, countRows] = await Promise.all([
    db
      .select({
        userId: leaderboardEntries.userId,
        displayName: users.displayName,
        name: users.name,
        image: users.image,
        bestWpmTenths: leaderboardEntries.bestWpmTenths,
        accuracyBps: leaderboardEntries.accuracyBps,
        achievedAt: leaderboardEntries.achievedAt,
        visualSettings: userPreferences.visualSettings,
      })
      .from(leaderboardEntries)
      .innerJoin(users, eq(leaderboardEntries.userId, users.id))
      .leftJoin(
        userPreferences,
        eq(userPreferences.userId, leaderboardEntries.userId),
      )
      .where(bucketFilter)
      .orderBy(
        desc(leaderboardEntries.bestWpmTenths),
        asc(leaderboardEntries.achievedAt),
        asc(leaderboardEntries.userId),
      )
      .limit(safeLimit),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(leaderboardEntries)
      .where(bucketFilter),
  ]);

  const entries: LeaderboardEntryDto[] = topRows.map((row, idx) => ({
    rank: idx + 1,
    userId: row.userId,
    displayName: resolveDisplayName(row.displayName, row.name),
    image: row.image ?? null,
    bestWpmTenths: row.bestWpmTenths,
    accuracyBps: row.accuracyBps,
    achievedAt: row.achievedAt.toISOString(),
    duck: extractDuckCosmetics(row.visualSettings),
  }));

  const totalPlayers = Number(countRows[0]?.count ?? 0);

  let currentUserRank: number | null = null;
  let currentUserEntry: LeaderboardEntryDto | null = null;

  if (params.currentUserId) {
    const inTop = entries.find((e) => e.userId === params.currentUserId);
    if (inTop) {
      currentUserRank = inTop.rank;
      currentUserEntry = inTop;
    } else {
      const [userRow] = await db
        .select({
          userId: leaderboardEntries.userId,
          displayName: users.displayName,
          name: users.name,
          image: users.image,
          bestWpmTenths: leaderboardEntries.bestWpmTenths,
          accuracyBps: leaderboardEntries.accuracyBps,
          achievedAt: leaderboardEntries.achievedAt,
          visualSettings: userPreferences.visualSettings,
        })
        .from(leaderboardEntries)
        .innerJoin(users, eq(leaderboardEntries.userId, users.id))
        .leftJoin(
          userPreferences,
          eq(userPreferences.userId, leaderboardEntries.userId),
        )
        .where(
          and(
            bucketFilter,
            eq(leaderboardEntries.userId, params.currentUserId),
          ),
        )
        .limit(1);

      if (userRow) {
        const [ahead] = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(leaderboardEntries)
          .where(
            and(
              bucketFilter,
              or(
                gt(leaderboardEntries.bestWpmTenths, userRow.bestWpmTenths),
                and(
                  eq(leaderboardEntries.bestWpmTenths, userRow.bestWpmTenths),
                  lt(leaderboardEntries.achievedAt, userRow.achievedAt),
                ),
                and(
                  eq(leaderboardEntries.bestWpmTenths, userRow.bestWpmTenths),
                  eq(leaderboardEntries.achievedAt, userRow.achievedAt),
                  lt(leaderboardEntries.userId, userRow.userId),
                ),
              ),
            ),
          );

        const rank = Number(ahead?.count ?? 0) + 1;
        currentUserRank = rank;
        currentUserEntry = {
          rank,
          userId: userRow.userId,
          displayName: resolveDisplayName(userRow.displayName, userRow.name),
          image: userRow.image ?? null,
          bestWpmTenths: userRow.bestWpmTenths,
          accuracyBps: userRow.accuracyBps,
          achievedAt: userRow.achievedAt.toISOString(),
          duck: extractDuckCosmetics(userRow.visualSettings),
        };
      }
    }
  }

  return {
    difficulty: params.difficulty,
    mode: params.mode,
    entries,
    totalPlayers,
    currentUserRank,
    currentUserEntry,
  };
}

export async function getUserProfile(
  db: AppDatabase,
  userId: string,
): Promise<ProfileResponse | null> {
  const [userRow] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!userRow) {
    return null;
  }

  const [statsRows, pbRows, matchRows] = await Promise.all([
    db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, userId))
      .limit(1),
    db
      .select()
      .from(leaderboardEntries)
      .where(eq(leaderboardEntries.userId, userId))
      .orderBy(
        asc(leaderboardEntries.mode),
        asc(leaderboardEntries.difficulty),
      ),
    db
      .select()
      .from(recentMatches)
      .where(eq(recentMatches.userId, userId))
      .orderBy(desc(recentMatches.createdAt), desc(recentMatches.id))
      .limit(MAX_RECENT_MATCHES_PER_USER),
  ]);

  const statsRow = statsRows[0];

  return {
    user: {
      id: userRow.id,
      email: userRow.email,
      displayName: resolveDisplayName(userRow.displayName, userRow.name),
      image: userRow.image ?? null,
      plan: userRow.plan === "pro" ? "pro" : "free",
      role: userRow.role === "admin" ? "admin" : "user",
    },
    stats: {
      gamesPlayed: statsRow?.gamesPlayed ?? 0,
      multiplayerWins: statsRow?.multiplayerWins ?? 0,
      totalWordsTyped: statsRow?.totalWordsTyped ?? 0,
      avgWpmTenths: statsRow?.avgWpmTenths ?? 0,
    },
    personalBests: pbRows.map((row) => ({
      difficulty: row.difficulty,
      mode: row.mode,
      bestWpmTenths: row.bestWpmTenths,
      accuracyBps: row.accuracyBps,
      achievedAt: row.achievedAt.toISOString(),
    })),
    recentMatches: matchRows.map((row) => ({
      id: row.id,
      mode: row.mode,
      roomType: row.roomType,
      difficulty: row.difficulty,
      isRanked: row.isRanked,
      wpmTenths: row.wpmTenths,
      grossWpmTenths: row.grossWpmTenths,
      accuracyBps: row.accuracyBps,
      durationMs: row.durationMs,
      placement: row.placement ?? null,
      playerCount: row.playerCount,
      flagged: row.flagged,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}
