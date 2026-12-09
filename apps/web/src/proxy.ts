import { NextResponse, type NextRequest } from "next/server";
import { buildContentSecurityPolicy, generateCspNonce } from "@/lib/csp";

/**
 * Next.js 16 request proxy that mints a per-request CSP nonce and propagates it
 * via both forwarded request headers (`x-nonce`, `Content-Security-Policy`)
 * and the HTTP response `Content-Security-Policy` header.
 */
export function proxy(request: NextRequest): NextResponse {
  const nonce = generateCspNonce();
  const isProd = process.env.NODE_ENV === "production";
  const realtimeUrl =
    process.env.NEXT_PUBLIC_REALTIME_URL ??
    process.env["NEXT_PUBLIC_REALTIME_URL"];

  const contentSecurityPolicyHeaderValue = buildContentSecurityPolicy({
    isProd,
    nonce,
    realtimeUrl,
  });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set(
    "Content-Security-Policy",
    contentSecurityPolicyHeaderValue,
  );

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  response.headers.set(
    "Content-Security-Policy",
    contentSecurityPolicyHeaderValue,
  );

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
