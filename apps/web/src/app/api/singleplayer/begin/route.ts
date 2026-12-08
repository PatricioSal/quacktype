import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import {
  getSinglePlayerSigningSecret,
  handleSinglePlayerBegin,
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

  const result = await handleSinglePlayerBegin(rawBody, {
    session,
    signingSecret: getSinglePlayerSigningSecret(),
  });

  return NextResponse.json(result.body, { status: result.status });
}
