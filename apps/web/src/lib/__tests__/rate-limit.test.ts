// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppDatabase } from "@/db";
import { rateLimits, schema } from "@/db/schema";
import {
  RATE_LIMIT_CLEANUP_AGE_MS,
  createBetterAuthRateLimitStorage,
  enforceRateLimit,
} from "../rate-limit";

const DRIZZLE_DIR = path.resolve(import.meta.dirname, "../../../drizzle");

async function applyGeneratedMigrations(client: PGlite): Promise<void> {
  const sqlFiles = readdirSync(DRIZZLE_DIR)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  expect(sqlFiles.length).toBeGreaterThan(0);

  for (const file of sqlFiles) {
    const migrationSql = readFileSync(path.join(DRIZZLE_DIR, file), "utf8");
    const statements = migrationSql
      .split("--> statement-breakpoint")
      .map((stmt) => stmt.trim())
      .filter((stmt) => stmt.length > 0);

    for (const statement of statements) {
      await client.exec(statement);
    }
  }
}

describe("Shared Postgres rate limiter (PGlite)", () => {
  let client: PGlite;
  let db: AppDatabase;

  beforeEach(async () => {
    client = new PGlite();
    await applyGeneratedMigrations(client);
    db = drizzle(client, { schema }) as unknown as AppDatabase;
  });

  afterEach(async () => {
    await client.close();
  });

  it("rate limiter blocks after limit and resets after window", async () => {
    const windowMs = 60_000;
    const baseNow = 1_765_000_000_000;

    // 1..3 within window succeed
    for (let i = 0; i < 3; i++) {
      const res = await enforceRateLimit(db, "profile:get:user-1", 3, windowMs, {
        nowMs: baseNow + i * 1_000,
        random: () => 0.99,
      });
      expect(res).toBeNull();
    }

    // Stored under api: prefix in rate_limits
    const [rowAfter3] = await db
      .select()
      .from(rateLimits)
      .where(eq(rateLimits.key, "api:profile:get:user-1"));
    expect(rowAfter3).toMatchObject({
      key: "api:profile:get:user-1",
      count: 3,
      lastRequest: baseNow,
    });

    // 4th call within window returns 429 { error: "RATE_LIMITED" } + Retry-After
    const blocked = await enforceRateLimit(
      db,
      "api:profile:get:user-1",
      3,
      windowMs,
      {
        nowMs: baseNow + 10_000,
        random: () => 0.99,
      },
    );
    expect(blocked).not.toBeNull();
    expect(blocked!.status).toBe(429);
    expect(blocked!.headers.get("Retry-After")).toBe("50");
    await expect(blocked!.json()).resolves.toEqual({ error: "RATE_LIMITED" });

    // Still inside window at +59_999ms -> still blocked
    const stillBlocked = await enforceRateLimit(
      db,
      "api:profile:get:user-1",
      3,
      windowMs,
      {
        nowMs: baseNow + 59_999,
        random: () => 0.99,
      },
    );
    expect(stillBlocked).not.toBeNull();
    expect(stillBlocked!.status).toBe(429);
    expect(stillBlocked!.headers.get("Retry-After")).toBe("1");

    // Once window elapses (>= baseNow + windowMs), counter resets cleanly to 1
    const afterReset = await enforceRateLimit(
      db,
      "api:profile:get:user-1",
      3,
      windowMs,
      {
        nowMs: baseNow + windowMs,
        random: () => 0.99,
      },
    );
    expect(afterReset).toBeNull();

    const [rowAfterReset] = await db
      .select()
      .from(rateLimits)
      .where(eq(rateLimits.key, "api:profile:get:user-1"));
    expect(rowAfterReset).toMatchObject({
      key: "api:profile:get:user-1",
      count: 1,
      lastRequest: baseNow + windowMs,
    });
  });

  it("cleanup removes rows older than 24h", async () => {
    const nowMs = 1_765_100_000_000;
    const staleTimestamp = nowMs - RATE_LIMIT_CLEANUP_AGE_MS - 1_000;
    const freshTimestamp = nowMs - RATE_LIMIT_CLEANUP_AGE_MS + 60_000;

    await db.insert(rateLimits).values([
      { key: "api:stale:1", count: 5, lastRequest: staleTimestamp },
      { key: "127.0.0.1|/sign-in/email", count: 3, lastRequest: staleTimestamp },
      { key: "api:fresh:1", count: 2, lastRequest: freshTimestamp },
    ]);

    // When random >= 0.01, probabilistic cleanup does NOT run
    const noCleanupRes = await enforceRateLimit(db, "api:active:1", 10, 60_000, {
      nowMs,
      random: () => 0.5,
    });
    expect(noCleanupRes).toBeNull();
    expect(await db.select().from(rateLimits)).toHaveLength(4);

    // When random < 0.01 (~1%), rows older than 24h are deleted while fresh rows stay
    const cleanupRes = await enforceRateLimit(db, "api:active:1", 10, 60_000, {
      nowMs,
      random: () => 0.005,
    });
    expect(cleanupRes).toBeNull();

    const remaining = await db.select().from(rateLimits);
    const remainingKeys = remaining.map((row) => row.key).sort();
    expect(remainingKeys).toEqual(["api:active:1", "api:fresh:1"]);
  });

  it("skips rate limiting cleanly when db is null", async () => {
    const res = await enforceRateLimit(null, "api:any:key", 1, 60_000);
    expect(res).toBeNull();
  });

  it("backs Better Auth customStorage.consume with atomic rate_limits rows", async () => {
    let now = 1_765_000_000_000;
    const storage = createBetterAuthRateLimitStorage(db, {
      nowMs: () => now,
      random: () => 0.99,
    });

    const key = "203.0.113.5|/sign-in/email";
    const rule = { window: 10, max: 3 };

    expect(await storage.consume(key, rule)).toEqual({
      allowed: true,
      retryAfter: null,
    });
    expect(await storage.consume(key, rule)).toEqual({
      allowed: true,
      retryAfter: null,
    });
    expect(await storage.consume(key, rule)).toEqual({
      allowed: true,
      retryAfter: null,
    });

    now += 2_000;
    expect(await storage.consume(key, rule)).toEqual({
      allowed: false,
      retryAfter: 8,
    });

    now += 8_000;
    expect(await storage.consume(key, rule)).toEqual({
      allowed: true,
      retryAfter: null,
    });
  });
});
