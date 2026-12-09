import type { BetterAuthRateLimitOptions } from "better-auth";
import { lt, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import type { AppDatabase } from "../db";
import { rateLimits } from "../db/schema";

export const RATE_LIMIT_CLEANUP_AGE_MS = 24 * 60 * 60 * 1000;
export const RATE_LIMIT_CLEANUP_PROBABILITY = 0.01;

export type BetterAuthRateLimitStorage = NonNullable<
  BetterAuthRateLimitOptions["customStorage"]
>;

export interface RateLimitOptions {
  nowMs?: number;
  random?: () => number;
}

export interface RateLimitConsumeResult {
  allowed: boolean;
  count: number;
  retryAfterSeconds: number | null;
}

/**
 * Deletes stale rate-limit rows whose `last_request` is older than 24 hours.
 */
export async function cleanupExpiredRateLimits(
  db: AppDatabase,
  nowMs: number = Date.now(),
): Promise<void> {
  const cutoffMs = Math.trunc(nowMs) - RATE_LIMIT_CLEANUP_AGE_MS;
  await db.delete(rateLimits).where(lt(rateLimits.lastRequest, cutoffMs));
}

/**
 * Atomically checks and increments a fixed-window rate-limit counter in Postgres.
 */
export async function consumeRateLimit(
  db: AppDatabase,
  key: string,
  limit: number,
  windowMs: number,
  options?: RateLimitOptions,
): Promise<RateLimitConsumeResult> {
  const safeWindowMs = Math.max(1, Math.trunc(windowMs));
  const safeLimit = Math.trunc(limit);
  const nowMs = Math.trunc(options?.nowMs ?? Date.now());

  if (safeLimit <= 0) {
    return {
      allowed: false,
      count: 0,
      retryAfterSeconds: Math.max(1, Math.ceil(safeWindowMs / 1000)),
    };
  }

  const windowStart = nowMs - safeWindowMs;
  const [row] = await db
    .insert(rateLimits)
    .values({
      key,
      count: 1,
      lastRequest: nowMs,
    })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`CASE
          WHEN ${rateLimits.lastRequest} <= ${windowStart}::bigint THEN 1
          WHEN ${rateLimits.count} <= ${safeLimit} THEN ${rateLimits.count} + 1
          ELSE ${rateLimits.count}
        END`,
        lastRequest: sql`CASE
          WHEN ${rateLimits.lastRequest} <= ${windowStart}::bigint THEN ${nowMs}::bigint
          ELSE ${rateLimits.lastRequest}
        END`,
      },
    })
    .returning({
      count: rateLimits.count,
      lastRequest: rateLimits.lastRequest,
    });

  if ((options?.random ?? Math.random)() < RATE_LIMIT_CLEANUP_PROBABILITY) {
    await cleanupExpiredRateLimits(db, nowMs);
  }

  const currentCount = row?.count ?? 1;
  const windowStartedAt = Number(row?.lastRequest ?? nowMs);

  if (currentCount <= safeLimit) {
    return {
      allowed: true,
      count: currentCount,
      retryAfterSeconds: null,
    };
  }

  const remainingMs = Math.max(1, windowStartedAt + safeWindowMs - nowMs);
  return {
    allowed: false,
    count: currentCount,
    retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
  };
}

/**
 * Enforces a custom API route rate limit backed by `rate_limits` using `api:`-prefixed keys.
 * Skips enforcement when `db` is null (e.g. unconfigured / static-preview mode).
 */
export async function enforceRateLimit(
  db: AppDatabase | null,
  key: string,
  limit: number,
  windowMs: number,
  options?: RateLimitOptions,
): Promise<Response | null> {
  if (!db) {
    return null;
  }

  const apiKey = key.startsWith("api:") ? key : `api:${key}`;
  const result = await consumeRateLimit(db, apiKey, limit, windowMs, options);
  if (result.allowed) {
    return null;
  }

  return NextResponse.json(
    { error: "RATE_LIMITED" },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfterSeconds ?? 1),
        "Cache-Control": "no-store",
      },
    },
  );
}

/**
 * Better Auth `customStorage` adapter sharing the Postgres `rate_limits` table.
 */
export function createBetterAuthRateLimitStorage(
  db: AppDatabase,
  options?: { nowMs?: () => number; random?: () => number },
): BetterAuthRateLimitStorage {
  return {
    consume: async (key, rule) => {
      const windowMs = Math.max(1, Math.trunc(rule.window * 1000));
      const result = await consumeRateLimit(db, key, rule.max, windowMs, {
        nowMs: options?.nowMs?.(),
        random: options?.random,
      });
      return {
        allowed: result.allowed,
        retryAfter: result.retryAfterSeconds,
      };
    },
  };
}
