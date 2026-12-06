import { NextResponse } from "next/server";
import { getDb, hasDatabaseUrl } from "@/db";
import { handleDeleteAccount } from "@/lib/account-service";
import { getServerSession } from "@/lib/session";

export async function DELETE(request: Request): Promise<Response> {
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

  const confirmation =
    typeof rawBody === "object" &&
    rawBody !== null &&
    !Array.isArray(rawBody) &&
    "confirmation" in rawBody
      ? (rawBody as { confirmation?: unknown }).confirmation
      : undefined;

  const result = await handleDeleteAccount({
    db: hasDatabaseUrl() ? getDb() : null,
    session,
    confirmation,
  });

  return NextResponse.json(result.body, { status: result.status });
}
