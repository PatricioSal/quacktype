import { NextResponse } from "next/server";

export const TRUSTED_IP_HEADERS = [
  "x-vercel-forwarded-for",
  "x-real-ip",
  "x-forwarded-for",
] as const;

export const MIN_SERVICE_SECRET_LENGTH = 32;

/**
 * Normalizes a service secret and rejects values shorter than 32 characters
 * outside test environments.
 */
export function resolveServiceSecret(
  rawSecret: string | null | undefined,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): string | null {
  const trimmed = rawSecret?.trim();
  if (!trimmed) {
    return null;
  }
  if (
    nodeEnv?.trim() !== "test" &&
    trimmed.length < MIN_SERVICE_SECRET_LENGTH
  ) {
    return null;
  }
  return trimmed;
}

/**
 * Returns a JSON response with `Cache-Control: no-store` merged into headers.
 */
export function jsonNoStore(body: unknown, init?: ResponseInit): NextResponse {
  const headers = new Headers(init?.headers);
  headers.set("Cache-Control", "no-store");
  return NextResponse.json(body, {
    ...init,
    headers,
  });
}

function forbiddenOriginResponse(): Response {
  return NextResponse.json(
    { error: "FORBIDDEN_ORIGIN" },
    {
      status: 403,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}

function resolveRequestHost(request: Request): string | null {
  const rawHostHeader = request.headers.get("host");
  if (rawHostHeader !== null) {
    const trimmed = rawHostHeader.trim();
    if (!trimmed || /[\s,]/.test(trimmed)) {
      return null;
    }
    return trimmed.toLowerCase();
  }

  try {
    const urlHost = new URL(request.url).host.trim();
    return urlHost ? urlHost.toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * Verifies same-origin for cookie-authenticated mutating routes.
 * - Rejects 403 when `Origin` is present and its host differs from request `Host`.
 * - When `Origin` is absent, rejects 403 if `Sec-Fetch-Site` is `cross-site` or `same-site`.
 */
export function assertSameOrigin(request: Request): Response | null {
  const rawOrigin = request.headers.get("origin");
  if (rawOrigin !== null) {
    const requestHost = resolveRequestHost(request);
    if (!requestHost) {
      return forbiddenOriginResponse();
    }

    const trimmedOrigin = rawOrigin.trim();
    if (!trimmedOrigin) {
      return forbiddenOriginResponse();
    }

    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(trimmedOrigin);
    } catch {
      return forbiddenOriginResponse();
    }

    if (
      (parsedOrigin.protocol !== "http:" &&
        parsedOrigin.protocol !== "https:") ||
      !parsedOrigin.host ||
      parsedOrigin.host.toLowerCase() !== requestHost
    ) {
      return forbiddenOriginResponse();
    }

    return null;
  }

  const secFetchSite = request.headers
    .get("sec-fetch-site")
    ?.trim()
    .toLowerCase();
  if (secFetchSite === "cross-site" || secFetchSite === "same-site") {
    return forbiddenOriginResponse();
  }

  return null;
}

/**
 * Extracts the first client IP value from trusted proxy headers in priority order.
 */
export function extractClientIp(headers: Headers): string {
  for (const headerName of TRUSTED_IP_HEADERS) {
    const raw = headers.get(headerName);
    if (!raw) continue;
    const first = raw.split(",")[0]?.trim();
    if (first) {
      return first.slice(0, 128);
    }
  }
  return "unknown";
}

export async function parseJsonBody(
  request: Request,
): Promise<{ ok: true; data: unknown } | { ok: false; response: Response }> {
  try {
    return { ok: true, data: await request.json() };
  } catch {
    return {
      ok: false,
      response: jsonNoStore({ error: "INVALID_JSON" }, { status: 400 }),
    };
  }
}
