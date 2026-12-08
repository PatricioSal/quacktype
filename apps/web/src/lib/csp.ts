const LOCAL_DEV_CONNECT_SOURCES = [
  "http://127.0.0.1:8787",
  "ws://127.0.0.1:8787",
  "http://localhost:8787",
  "ws://localhost:8787",
] as const;

const DELIMITER_OR_WHITESPACE_REGEX = /[\s;,]/;

function deriveRealtimeConnectOrigins(
  realtimeUrl: string | null | undefined,
): string[] {
  const trimmed = realtimeUrl?.trim();
  if (!trimmed || DELIMITER_OR_WHITESPACE_REGEX.test(trimmed)) {
    return [];
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return [];
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return [];
  }

  if (!parsed.origin || parsed.origin === "null") {
    return [];
  }

  if (DELIMITER_OR_WHITESPACE_REGEX.test(parsed.origin)) {
    return [];
  }

  const wsProtocol = parsed.protocol === "https:" ? "wss:" : "ws:";
  const wsOrigin = `${wsProtocol}//${parsed.host}`;
  return [parsed.origin, wsOrigin];
}

/**
 * Builds the Next.js Content-Security-Policy header string.
 * Only `connect-src` expands with validated HTTP(S) and matching WS(S) origins.
 */
export function buildContentSecurityPolicy(options: {
  isProd: boolean;
  realtimeUrl?: string | null;
}): string {
  const connectSources = new Set<string>(["'self'"]);

  if (!options.isProd) {
    for (const devOrigin of LOCAL_DEV_CONNECT_SOURCES) {
      connectSources.add(devOrigin);
    }
  }

  for (const origin of deriveRealtimeConnectOrigins(options.realtimeUrl)) {
    connectSources.add(origin);
  }

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    options.isProd
      ? "script-src 'self' 'unsafe-inline'"
      : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    `connect-src ${Array.from(connectSources).join(" ")}`,
  ].join("; ");
}
