import {
  CreateRoomResponseSchema,
  PublicRoomsResponseSchema,
  QuickMatchResponseSchema,
  RealtimeTokenResponseSchema,
  normalizeRoomCode,
  type CreateRoomResponse,
  type Difficulty,
  type PublicRoomsResponse,
  type QuickMatchResponse,
  type RealtimeTokenResponse,
} from "@typing-game/shared";

interface SafeParseSchema<T> {
  safeParse(
    data: unknown,
  ):
    | { success: true; data: T }
    | { success: false; error: unknown };
}

const LOCAL_DEV_REALTIME_URL = "http://127.0.0.1:8787";

/**
 * Error thrown by realtime client HTTP/WebSocket helpers with optional HTTP status and error code.
 */
export class RealtimeClientError extends Error {
  readonly status?: number;
  readonly code?: string;

  constructor(
    message: string,
    options?: { status?: number; code?: string; cause?: unknown },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "RealtimeClientError";
    this.status = options?.status;
    this.code = options?.code;
  }
}

function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, "");
}

function parseHttpBaseUrl(rawUrl: string): URL | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\s;,]/.test(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }

  return parsed;
}

/**
 * Resolves the realtime worker base URL from `NEXT_PUBLIC_REALTIME_URL`.
 * Falls back to local dev port 8787 only outside production when unset.
 */
export function getRealtimeBaseUrl(
  envUrl: string | null | undefined = process.env.NEXT_PUBLIC_REALTIME_URL,
): string | null {
  const trimmed = envUrl?.trim();
  if (!trimmed) {
    return process.env.NODE_ENV !== "production"
      ? LOCAL_DEV_REALTIME_URL
      : null;
  }

  const parsed = parseHttpBaseUrl(trimmed);
  if (!parsed) {
    return null;
  }

  return stripTrailingSlashes(trimmed);
}

/**
 * Converts an HTTP(S) realtime worker base URL and room code into a WebSocket room URL.
 */
export function buildRoomWebSocketUrl(
  baseUrl: string,
  roomCode: string,
): string {
  const parsed = parseHttpBaseUrl(baseUrl);
  if (!parsed) {
    throw new RealtimeClientError("Invalid realtime base URL", {
      code: "INVALID_URL",
    });
  }

  const normalizedCode = normalizeRoomCode(roomCode);
  if (!normalizedCode) {
    throw new RealtimeClientError("Room code is required", {
      code: "INVALID_ROOM_CODE",
    });
  }

  parsed.protocol = parsed.protocol === "https:" ? "wss:" : "ws:";
  const basePath = stripTrailingSlashes(parsed.pathname);
  parsed.pathname = `${basePath}/rooms/${encodeURIComponent(normalizedCode)}/ws`;
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString();
}

function buildEndpointUrl(baseUrl: string, path: string): string {
  const parsed = parseHttpBaseUrl(baseUrl);
  if (!parsed) {
    throw new RealtimeClientError("Invalid realtime base URL", {
      code: "INVALID_URL",
    });
  }
  return `${stripTrailingSlashes(baseUrl.trim())}${path}`;
}

async function performFetch(
  url: string,
  init: RequestInit,
  fetchImpl?: typeof fetch,
): Promise<Response> {
  try {
    return fetchImpl
      ? await fetchImpl(url, init)
      : await globalThis.fetch(url, init);
  } catch (error) {
    throw new RealtimeClientError(
      error instanceof Error ? error.message : "Network request failed",
      { code: "NETWORK_ERROR", cause: error },
    );
  }
}

async function buildErrorFromResponse(res: Response): Promise<RealtimeClientError> {
  let code: string | undefined;
  let message = `Realtime request failed with status ${res.status}`;

  try {
    const body: unknown = await res.json();
    if (body && typeof body === "object") {
      const record = body as Record<string, unknown>;
      if (typeof record.code === "string" && record.code.length > 0) {
        code = record.code;
      } else if (typeof record.error === "string" && record.error.length > 0) {
        code = record.error;
      }
      if (typeof record.message === "string" && record.message.length > 0) {
        message = record.message;
      } else if (typeof record.error === "string" && record.error.length > 0) {
        message = record.error;
      }
    }
  } catch {
    // Response was not JSON; retain default HTTP status message.
  }

  return new RealtimeClientError(message, { status: res.status, code });
}

async function parseValidatedJson<T>(
  res: Response,
  schema: SafeParseSchema<T>,
): Promise<T> {
  let payload: unknown;
  try {
    payload = await res.json();
  } catch (error) {
    throw new RealtimeClientError("Invalid JSON response from realtime server", {
      status: res.status,
      code: "INVALID_RESPONSE",
      cause: error,
    });
  }

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new RealtimeClientError("Unexpected response shape from realtime server", {
      status: res.status,
      code: "INVALID_RESPONSE",
      cause: parsed.error,
    });
  }

  return parsed.data;
}

async function requestRealtimeJson<T>(
  url: string,
  init: RequestInit,
  schema: SafeParseSchema<T>,
  fetchImpl?: typeof fetch,
): Promise<T> {
  const res = await performFetch(url, init, fetchImpl);
  if (!res.ok) {
    throw await buildErrorFromResponse(res);
  }
  return parseValidatedJson(res, schema);
}

/**
 * Creates a private multiplayer room on the realtime worker.
 */
export async function createPrivateRoom(
  baseUrl: string,
  difficulty: Difficulty,
  fetchImpl?: typeof fetch,
): Promise<CreateRoomResponse> {
  return requestRealtimeJson(
    buildEndpointUrl(baseUrl, "/rooms"),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ difficulty }),
    },
    CreateRoomResponseSchema,
    fetchImpl,
  );
}

/**
 * Finds or creates an open public multiplayer room for the requested difficulty.
 */
export async function requestQuickMatch(
  baseUrl: string,
  difficulty: Difficulty,
  fetchImpl?: typeof fetch,
): Promise<QuickMatchResponse> {
  return requestRealtimeJson(
    buildEndpointUrl(baseUrl, "/public/quick-match"),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ difficulty }),
    },
    QuickMatchResponseSchema,
    fetchImpl,
  );
}

/**
 * Lists open public multiplayer rooms awaiting players.
 */
export async function listPublicRooms(
  baseUrl: string,
  fetchImpl?: typeof fetch,
): Promise<PublicRoomsResponse> {
  return requestRealtimeJson(
    buildEndpointUrl(baseUrl, "/public/rooms"),
    { method: "GET" },
    PublicRoomsResponseSchema,
    fetchImpl,
  );
}

/**
 * Fetches a short-lived realtime JWT for signed-in users, or returns `null` for guests (HTTP 401).
 */
export async function fetchRealtimeAuthToken(
  fetchImpl?: typeof fetch,
): Promise<RealtimeTokenResponse | null> {
  const res = await performFetch(
    "/api/realtime/token",
    {
      method: "POST",
      credentials: "same-origin",
    },
    fetchImpl,
  );

  if (res.status === 401) {
    return null;
  }

  if (!res.ok) {
    throw await buildErrorFromResponse(res);
  }

  return parseValidatedJson(res, RealtimeTokenResponseSchema);
}
