import { toNextJsHandler } from "better-auth/next-js";
import { NextResponse } from "next/server";
import { hasDatabaseUrl } from "@/db";
import { getAuth } from "@/lib/auth";

function authNotConfiguredResponse() {
  return NextResponse.json(
    { error: "AUTH_NOT_CONFIGURED" },
    { status: 503 },
  );
}

export async function GET(request: Request): Promise<Response> {
  if (!hasDatabaseUrl()) {
    return authNotConfiguredResponse();
  }
  return toNextJsHandler(getAuth()).GET(request);
}

export async function POST(request: Request): Promise<Response> {
  if (!hasDatabaseUrl()) {
    return authNotConfiguredResponse();
  }
  return toNextJsHandler(getAuth()).POST(request);
}
