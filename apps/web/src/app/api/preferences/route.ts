import { NextResponse } from "next/server";
import { getDb, hasDatabaseUrl } from "@/db";
import {
  handleGetPreferences,
  handleUpdatePreferences,
} from "@/lib/preferences-service";
import { getServerSession } from "@/lib/session";

export async function GET(request: Request): Promise<Response> {
  const session = await getServerSession(request.headers);
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const result = await handleGetPreferences({
    db: hasDatabaseUrl() ? getDb() : null,
    session,
  });

  return NextResponse.json(result.body, { status: result.status });
}

export async function PUT(request: Request): Promise<Response> {
  const session = await getServerSession(request.headers);
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const result = await handleUpdatePreferences(rawBody, {
    db: hasDatabaseUrl() ? getDb() : null,
    session,
  });

  return NextResponse.json(result.body, { status: result.status });
}
