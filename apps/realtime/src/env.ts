import type { RoomDO } from "./room-do";

export const DEFAULT_COUNTDOWN_MS = 3_000;
export const DEFAULT_DISCONNECT_GRACE_MS = 10_000;
export const DEFAULT_MAX_RACE_MS = 180_000;
export const DEFAULT_IDLE_CLEANUP_MS = 300_000;

export interface RealtimeEnv {
  ROOMS: DurableObjectNamespace<RoomDO>;
  LOBBY_DIRECTORY: DurableObjectNamespace;
  WEB_APP_URL?: string;
  REALTIME_JWT_SECRET?: string;
  INTERNAL_SETTLEMENT_SECRET?: string;
  REALTIME_ALLOWED_ORIGINS?: string;
  COUNTDOWN_MS?: string;
  DISCONNECT_GRACE_MS?: string;
  MAX_RACE_MS?: string;
  IDLE_CLEANUP_MS?: string;
}

export interface RoomTimersConfig {
  countdownMs: number;
  disconnectGraceMs: number;
  maxRaceMs: number;
  idleCleanupMs: number;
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
  };
}
