import { getDb, hasDatabaseUrl } from "@/db";
import { getLeaderboard } from "@/db/settlement";
import { getRealtimeBaseUrl, listPublicRooms } from "@/lib/realtime-client";

export interface HomepageTopEntry {
  rank: number;
  displayName: string;
  wpm: number;
  accuracyPercent: number;
}

export interface HomepageActivitySnapshot {
  activeRacers: number;
  openRooms: number;
  totalRankedPlayers: number;
  topEntries: HomepageTopEntry[];
}

const CACHE_TTL_MS = 60_000;
const FETCH_TIMEOUT_MS = 350;

const EMPTY_SNAPSHOT: HomepageActivitySnapshot = {
  activeRacers: 0,
  openRooms: 0,
  totalRankedPlayers: 0,
  topEntries: [],
};

let cachedSnapshot: HomepageActivitySnapshot | null = null;
let cachedAtMs = 0;

function withTimeout<T>(promise: Promise<T>, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), FETCH_TIMEOUT_MS);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(fallback);
      });
  });
}

async function fetchLiveRoomsSummary(): Promise<{
  activeRacers: number;
  openRooms: number;
}> {
  const realtimeUrl = getRealtimeBaseUrl();
  if (!realtimeUrl) {
    return { activeRacers: 0, openRooms: 0 };
  }

  try {
    const response = await listPublicRooms(realtimeUrl, (input, init) =>
      globalThis.fetch(input, {
        ...init,
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      }),
    );
    const activeRacers = response.rooms.reduce(
      (sum, room) => sum + Math.max(0, room.playerCount),
      0,
    );
    return {
      activeRacers,
      openRooms: response.rooms.length,
    };
  } catch {
    return { activeRacers: 0, openRooms: 0 };
  }
}

async function fetchTopLeaderboardEntries(): Promise<{
  totalRankedPlayers: number;
  topEntries: HomepageTopEntry[];
}> {
  if (!hasDatabaseUrl()) {
    return { totalRankedPlayers: 0, topEntries: [] };
  }

  try {
    const leaderboard = await withTimeout(
      getLeaderboard(getDb(), {
        difficulty: "easy",
        mode: "single",
        limit: 3,
      }),
      null,
    );
    if (!leaderboard) {
      return { totalRankedPlayers: 0, topEntries: [] };
    }

    return {
      totalRankedPlayers: leaderboard.totalPlayers,
      topEntries: leaderboard.entries.slice(0, 3).map((entry) => ({
        rank: entry.rank,
        displayName: entry.displayName,
        wpm: Number((entry.bestWpmTenths / 10).toFixed(1)),
        accuracyPercent: Number((entry.accuracyBps / 100).toFixed(1)),
      })),
    };
  } catch {
    return { totalRankedPlayers: 0, topEntries: [] };
  }
}

/**
 * Fetches live room activity and top-3 Easy Solo leaderboard entries for the
 * homepage social-proof strip, using a 60s cache and 350ms timeout budget.
 */
export async function getHomepageActivitySnapshot(): Promise<HomepageActivitySnapshot> {
  if (process.env.NODE_ENV === "test") {
    return EMPTY_SNAPSHOT;
  }

  const now = Date.now();
  if (cachedSnapshot && now - cachedAtMs < CACHE_TTL_MS) {
    return cachedSnapshot;
  }

  const [roomsSummary, leaderboardSummary] = await Promise.all([
    fetchLiveRoomsSummary(),
    fetchTopLeaderboardEntries(),
  ]);

  const snapshot: HomepageActivitySnapshot = {
    activeRacers: roomsSummary.activeRacers,
    openRooms: roomsSummary.openRooms,
    totalRankedPlayers: leaderboardSummary.totalRankedPlayers,
    topEntries: leaderboardSummary.topEntries,
  };

  cachedSnapshot = snapshot;
  cachedAtMs = now;
  return snapshot;
}
