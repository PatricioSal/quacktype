const HEYCATCH_INGEST_ORIGIN = "https://in.heycatch.ai";

const LOCAL_DEV_CONNECT_SOURCES = [
  "http://127.0.0.1:8787",
  "ws://127.0.0.1:8787",
  "http://localhost:8787",
  "ws://localhost:8787",
] as const;

const ALLOWED_IMG_SOURCES = [
  "'self'",
  "data:",
  "https://avatars.githubusercontent.com",
  "https://lh3.googleusercontent.com",
] as const;

const DELIMITER_OR_WHITESPACE_REGEX = /[\s;,]/;
const VALID_NONCE_REGEX = /^[A-Za-z0-9+/_-]+={0,2}$/;

/**
 * Generates a cryptographically random base64 nonce for per-request CSP headers.
 */
export function generateCspNonce(): string {
  return Buffer.from(crypto.randomUUID()).toString("base64");
}

function validateCspNonce(
  nonce: string | null | undefined,
  isProd: boolean,
): string | null {
  if (nonce === undefined || nonce === null) {
    if (isProd) {
      throw new Error("A non-empty CSP nonce is required in production.");
    }
    return null;
  }

  const trimmed = nonce.trim();
  if (!trimmed || !VALID_NONCE_REGEX.test(trimmed)) {
    throw new Error("Invalid CSP nonce format.");
  }

  return trimmed;
}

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
 * Production uses per-request script nonces with `'strict-dynamic'` (no `'unsafe-inline'`);
 * `connect-src` expands only with validated HTTP(S) and matching WS(S) origins.
 */
export function buildContentSecurityPolicy(options: {
  isProd: boolean;
  nonce?: string | null;
  realtimeUrl?: string | null;
}): string {
  const nonce = validateCspNonce(options.nonce, options.isProd);
  const connectSources = new Set<string>(["'self'", HEYCATCH_INGEST_ORIGIN]);

  if (!options.isProd) {
    for (const devOrigin of LOCAL_DEV_CONNECT_SOURCES) {
      connectSources.add(devOrigin);
    }
  }

  for (const origin of deriveRealtimeConnectOrigins(options.realtimeUrl)) {
    connectSources.add(origin);
  }

  let scriptSrc: string;
  if (options.isProd) {
    scriptSrc = `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`;
  } else if (nonce) {
    scriptSrc = `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval'`;
  } else {
    scriptSrc = "script-src 'self' 'unsafe-inline' 'unsafe-eval'";
  }

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    `img-src ${ALLOWED_IMG_SOURCES.join(" ")}`,
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    scriptSrc,
    `connect-src ${Array.from(connectSources).join(" ")}`,
  ].join("; ");
}
