import { toNextJsHandler } from "better-auth/next-js";
import { NextResponse } from "next/server";
import { hasDatabaseUrl } from "@/db";
import { getAuth } from "@/lib/auth";
import { withRouteErrorBoundary } from "@/lib/route-boundary";

function authNotConfiguredResponse() {
  return NextResponse.json(
    { error: "AUTH_NOT_CONFIGURED" },
    { status: 503 },
  );
}

export const GET = withRouteErrorBoundary(async (request: Request) => {
  if (!hasDatabaseUrl()) {
    return authNotConfiguredResponse();
  }
  return toNextJsHandler(getAuth()).GET(request);
});

export const POST = withRouteErrorBoundary(async (request: Request) => {
  if (!hasDatabaseUrl()) {
    return authNotConfiguredResponse();
  }
  return toNextJsHandler(getAuth()).POST(request);
});
