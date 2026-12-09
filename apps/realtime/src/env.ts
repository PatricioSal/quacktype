import type { LobbyDirectoryDO } from "./lobby-directory-do";
import type { RoomDO } from "./room-do";

export const DEFAULT_COUNTDOWN_MS = 3_000;
export const DEFAULT_DISCONNECT_GRACE_MS = 10_000;
export const DEFAULT_MAX_RACE_MS = 180_000;
export const DEFAULT_IDLE_CLEANUP_MS = 300_000;
export const DEFAULT_AUTO_START_MS = 10_000;
export const DEFAULT_AUTO_START_FULL_MS = 3_000;
export const DEFAULT_PODIUM_MS = 15_000;
export const DEFAULT_PACER_TICK_MS = 500;
export const DEFAULT_SETTLEMENT_RETRY_BASE_MS = 1_000;
export const DEFAULT_SETTLEMENT_TIMEOUT_MS = 10_000;
export const DEFAULT_HELLO_TIMEOUT_MS = 10_000;

export interface RealtimeEnv {
  ROOMS: DurableObjectNamespace<RoomDO>;
  LOBBY_DIRECTORY: DurableObjectNamespace<LobbyDirectoryDO>;
  ROOM_CREATE_LIMITER: RateLimit;
  WS_CONNECT_LIMITER: RateLimit;
  WEB_APP_URL?: string;
  REALTIME_JWT_SECRET?: string;
  INTERNAL_SETTLEMENT_SECRET?: string;
  REALTIME_ALLOWED_ORIGINS?: string;
  COUNTDOWN_MS?: string;
  DISCONNECT_GRACE_MS?: string;
  MAX_RACE_MS?: string;
  IDLE_CLEANUP_MS?: string;
  AUTO_START_MS?: string;
  AUTO_START_FULL_MS?: string;
  PODIUM_MS?: string;
  PACER_TICK_MS?: string;
  SETTLEMENT_RETRY_BASE_MS?: string;
  SETTLEMENT_TIMEOUT_MS?: string;
  HELLO_TIMEOUT_MS?: string;
}

export interface RoomTimersConfig {
  countdownMs: number;
  disconnectGraceMs: number;
  maxRaceMs: number;
  idleCleanupMs: number;
  autoStartMs: number;
  autoStartFullMs: number;
  podiumMs: number;
  pacerTickMs: number;
  settlementRetryBaseMs: number;
  settlementTimeoutMs: number;
  helloTimeoutMs: number;
}

declare global {
  namespace Cloudflare {
    interface Env extends RealtimeEnv {}
  }
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) {
    return fallback;
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Resolves room lifecycle timer durations from env overrides with production defaults.
 */
export function getRoomTimers(env: RealtimeEnv): RoomTimersConfig {
  return {
    countdownMs: parsePositiveInt(env.COUNTDOWN_MS, DEFAULT_COUNTDOWN_MS),
    disconnectGraceMs: parsePositiveInt(
      env.DISCONNECT_GRACE_MS,
      DEFAULT_DISCONNECT_GRACE_MS,
    ),
    maxRaceMs: parsePositiveInt(env.MAX_RACE_MS, DEFAULT_MAX_RACE_MS),
    idleCleanupMs: parsePositiveInt(
      env.IDLE_CLEANUP_MS,
      DEFAULT_IDLE_CLEANUP_MS,
    ),
    autoStartMs: parsePositiveInt(env.AUTO_START_MS, DEFAULT_AUTO_START_MS),
    autoStartFullMs: parsePositiveInt(
      env.AUTO_START_FULL_MS,
      DEFAULT_AUTO_START_FULL_MS,
    ),
    podiumMs: parsePositiveInt(env.PODIUM_MS, DEFAULT_PODIUM_MS),
    pacerTickMs: parsePositiveInt(env.PACER_TICK_MS, DEFAULT_PACER_TICK_MS),
    settlementRetryBaseMs: parsePositiveInt(
      env.SETTLEMENT_RETRY_BASE_MS,
      DEFAULT_SETTLEMENT_RETRY_BASE_MS,
    ),
    settlementTimeoutMs: parsePositiveInt(
      env.SETTLEMENT_TIMEOUT_MS,
      DEFAULT_SETTLEMENT_TIMEOUT_MS,
    ),
    helloTimeoutMs: parsePositiveInt(
      env.HELLO_TIMEOUT_MS,
      DEFAULT_HELLO_TIMEOUT_MS,
    ),
  };
}
