import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { schema } from "./schema";

export type AppDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;

let cachedDb: AppDatabase | null = null;
let cachedPool: Pool | null = null;

export function isStaticTestMode(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    env.VERCEL_ENV?.trim() === "preview" ||
    env.STATIC_TEST_MODE?.trim().toLowerCase() === "true"
  );
}

export function hasDatabaseUrl(): boolean {
  if (isStaticTestMode()) {
    return false;
  }
  return Boolean(process.env.DATABASE_URL?.trim());
}

export function getDb(): AppDatabase {
  if (isStaticTestMode()) {
    throw new Error(
      "Database access is disabled in static testing mode (VERCEL_ENV=preview or STATIC_TEST_MODE=true).",
    );
  }

  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not configured. Set DATABASE_URL in your environment before accessing the database.",
    );
  }

  if (!cachedDb) {
    cachedPool = new Pool({ connectionString });
    cachedDb = drizzle(cachedPool, { schema }) as unknown as AppDatabase;
  }

  return cachedDb;
}
