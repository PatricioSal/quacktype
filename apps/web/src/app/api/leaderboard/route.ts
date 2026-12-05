import { NextResponse } from "next/server";
import { getDb, hasDatabaseUrl } from "@/db";
import { handleGetLeaderboard } from "@/lib/leaderboard-service";
import { getServerSession } from "@/lib/session";

export async function GET(request: Request): Promise<Response> {
  const db = hasDatabaseUrl() ? getDb() : null;
  const session = db
    ? await getServerSession(request.headers).catch(() => null)
    : null;

  const { searchParams } = new URL(request.url);
  const result = await handleGetLeaderboard(searchParams, { db, session });

  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
