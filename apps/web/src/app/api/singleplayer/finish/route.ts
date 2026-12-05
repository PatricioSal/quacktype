import { NextResponse } from "next/server";
import { getDb, hasDatabaseUrl } from "@/db";
import { getServerSession } from "@/lib/session";
import {
  getSinglePlayerSigningSecret,
  handleSinglePlayerFinish,
} from "@/lib/singleplayer-service";

export async function POST(request: Request): Promise<Response> {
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

  const result = await handleSinglePlayerFinish(rawBody, {
    db: hasDatabaseUrl() ? getDb() : null,
    session,
    signingSecret: getSinglePlayerSigningSecret(),
  });

  return NextResponse.json(result.body, { status: result.status });
}
