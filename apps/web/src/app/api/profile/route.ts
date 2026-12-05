import { NextResponse } from "next/server";
import { getDb, hasDatabaseUrl } from "@/db";
import { handleGetProfile } from "@/lib/profile-service";
import { getServerSession } from "@/lib/session";

export async function GET(request: Request): Promise<Response> {
  const session = await getServerSession(request.headers);
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const result = await handleGetProfile({
    db: hasDatabaseUrl() ? getDb() : null,
    session,
  });

  return NextResponse.json(result.body, { status: result.status });
}
