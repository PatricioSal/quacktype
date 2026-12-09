import {
  CreateRoomRequestSchema,
  CreateRoomResponseSchema,
  RoomCodeSchema,
  generateRoomCode,
  normalizeRoomCode,
} from "@typing-game/shared";
import type { RealtimeEnv } from "./env";
import { LobbyDirectoryDO, getLobbyDirectoryStub } from "./lobby-directory-do";
import { RoomDO } from "./room-do";

export { LobbyDirectoryDO, RoomDO };

const MAX_ROOM_CODE_ATTEMPTS = 5;

function parseAllowedOrigins(env: RealtimeEnv): string[] | null {
  const configured = env.REALTIME_ALLOWED_ORIGINS?.trim();
  if (!configured) {
    return null;
  }

  const allowedOrigins = configured
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0 && origin !== "*");

  return allowedOrigins.length > 0 ? allowedOrigins : null;
}

function validateAllowedOrigin(
  request: Request,
  allowedOrigins: readonly string[] | null,
):
  | { ok: true }
  | {
      ok: false;
      code: "ORIGIN_NOT_CONFIGURED" | "FORBIDDEN_ORIGIN";
      message: string;
    } {
  if (!allowedOrigins) {
    return {
      ok: false,
      code: "ORIGIN_NOT_CONFIGURED",
      message: "Realtime allowed origins are not configured",
    };
  }

  const requestOrigin = request.headers.get("Origin");
  if (!requestOrigin || !allowedOrigins.includes(requestOrigin)) {
    return {
      ok: false,
      code: "FORBIDDEN_ORIGIN",
      message: "Origin not allowed",
    };
  }

  return { ok: true };
}

function requireAllowedOrigin(
  request: Request,
  env: RealtimeEnv,
  corsHeaders: Record<string, string>,
): Response | null {
  const originCheck = validateAllowedOrigin(request, parseAllowedOrigins(env));
  if (originCheck.ok) {
    return null;
  }
  return withCors(
    Response.json(
      { code: originCheck.code, message: originCheck.message },
      { status: 403 },
    ),
    corsHeaders,
  );
}

function getClientIp(request: Request): string {
  return request.headers.get("CF-Connecting-IP")?.trim() || "unknown";
}

function resolveCorsHeaders(
  request: Request,
  env: RealtimeEnv,
): Record<string, string> {
  const baseHeaders: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };

  const allowedOrigins = parseAllowedOrigins(env);
  const requestOrigin = request.headers.get("Origin");
  if (
    allowedOrigins &&
    requestOrigin &&
    allowedOrigins.includes(requestOrigin)
  ) {
    baseHeaders["Access-Control-Allow-Origin"] = requestOrigin;
  }

  return baseHeaders;
}

function withCors(
  response: Response,
  corsHeaders: Record<string, string>,
): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders)) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function checkRateLimit(
  limiter: RateLimit,
  request: Request,
  corsHeaders: Record<string, string>,
  keyPrefix = "",
): Promise<Response | null> {
  const outcome = await limiter.limit({
    key: `${keyPrefix}${getClientIp(request)}`,
  });
  if (outcome.success) {
    return null;
  }
  return withCors(
    Response.json(
      { code: "RATE_LIMITED", message: "Too many requests" },
      { status: 429 },
    ),
    corsHeaders,
  );
}

async function createPrivateRoom(
  request: Request,
  env: RealtimeEnv,
): Promise<Response> {
  let rawBody: unknown = {};
  const bodyText = await request.text();
  if (bodyText.trim().length > 0) {
    try {
      rawBody = JSON.parse(bodyText);
    } catch {
      return Response.json(
        { code: "INVALID_REQUEST", message: "Malformed JSON request body" },
        { status: 400 },
      );
    }
  }

  const parsed = CreateRoomRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      { code: "INVALID_REQUEST", message: "Invalid room creation parameters" },
      { status: 400 },
    );
  }

  const { difficulty } = parsed.data;
  const now = Date.now();

  for (let attempt = 0; attempt < MAX_ROOM_CODE_ATTEMPTS; attempt += 1) {
    const roomCode = generateRoomCode();
    const stub = env.ROOMS.get(env.ROOMS.idFromName(roomCode));
    const initRes = await stub.fetch("https://room.internal/internal/init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomCode,
        visibility: "private",
        difficulty,
        createdAt: now,
      }),
    });
    await initRes.body?.cancel().catch(() => undefined);

    if (initRes.status === 409) {
      continue;
    }

    if (!initRes.ok) {
      return Response.json(
        { code: "INTERNAL_ERROR", message: "Failed to initialize room" },
        { status: 500 },
      );
    }

    const payload = CreateRoomResponseSchema.parse({
      roomCode,
      inviteUrl: `/room/${roomCode}`,
      visibility: "private",
      difficulty,
    });
    return Response.json(payload, { status: 201 });
  }

  return Response.json(
    {
      code: "ROOM_ALLOCATION_FAILED",
      message: "Unable to allocate unique room code",
    },
    { status: 503 },
  );
}

export default {
  async fetch(request: Request, env: RealtimeEnv): Promise<Response> {
    let corsHeaders: Record<string, string> = { Vary: "Origin" };

    try {
      corsHeaders = resolveCorsHeaders(request, env);

      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders });
      }

      const url = new URL(request.url);

      if (request.method === "GET" && url.pathname === "/health") {
        return withCors(
          Response.json({ ok: true }, { status: 200 }),
          corsHeaders,
        );
      }

      if (request.method === "POST" && url.pathname === "/rooms") {
        const forbidden = requireAllowedOrigin(request, env, corsHeaders);
        if (forbidden) {
          return forbidden;
        }

        const limited = await checkRateLimit(
          env.ROOM_CREATE_LIMITER,
          request,
          corsHeaders,
        );
        if (limited) {
          return limited;
        }

        const response = await createPrivateRoom(request, env);
        return withCors(response, corsHeaders);
      }

      if (request.method === "POST" && url.pathname === "/public/quick-match") {
        const forbidden = requireAllowedOrigin(request, env, corsHeaders);
        if (forbidden) {
          return forbidden;
        }

        const limited = await checkRateLimit(
          env.ROOM_CREATE_LIMITER,
          request,
          corsHeaders,
        );
        if (limited) {
          return limited;
        }

        const lobbyStub = getLobbyDirectoryStub(env);
        const bodyText = await request.text();
        const response = await lobbyStub.fetch(
          "https://lobby.internal/internal/quick-match",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: bodyText,
          },
        );
        return withCors(response, corsHeaders);
      }

      if (request.method === "GET" && url.pathname === "/public/rooms") {
        const limited = await checkRateLimit(
          env.WS_CONNECT_LIMITER,
          request,
          corsHeaders,
          "public-rooms:",
        );
        if (limited) {
          return limited;
        }

        const lobbyStub = getLobbyDirectoryStub(env);
        const response = await lobbyStub.fetch(
          "https://lobby.internal/internal/rooms",
          { method: "GET" },
        );
        return withCors(response, corsHeaders);
      }

      const wsMatch = /^\/rooms\/([^/]+)\/ws$/.exec(url.pathname);
      if (request.method === "GET" && wsMatch) {
        const forbidden = requireAllowedOrigin(request, env, corsHeaders);
        if (forbidden) {
          return forbidden;
        }

        let decodedCode: string;
        try {
          decodedCode = decodeURIComponent(wsMatch[1]!);
        } catch {
          return withCors(
            Response.json(
              {
                code: "INVALID_ROOM_CODE",
                message: "Invalid room code encoding",
              },
              { status: 400 },
            ),
            corsHeaders,
          );
        }

        const normalized = normalizeRoomCode(decodedCode);
        const parsedCode = RoomCodeSchema.safeParse(normalized);
        if (!parsedCode.success) {
          return withCors(
            Response.json(
              { code: "INVALID_ROOM_CODE", message: "Invalid room code" },
              { status: 400 },
            ),
            corsHeaders,
          );
        }

        if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
          return withCors(
            Response.json(
              {
                code: "UPGRADE_REQUIRED",
                message: "WebSocket upgrade required",
              },
              { status: 426 },
            ),
            corsHeaders,
          );
        }

        const limited = await checkRateLimit(
          env.WS_CONNECT_LIMITER,
          request,
          corsHeaders,
        );
        if (limited) {
          return limited;
        }

        const stub = env.ROOMS.get(env.ROOMS.idFromName(parsedCode.data));
        return await stub.fetch(request);
      }

      return withCors(
        Response.json(
          { code: "NOT_FOUND", message: "Route not found" },
          { status: 404 },
        ),
        corsHeaders,
      );
    } catch (error) {
      console.error("[realtime] unhandled fetch error:", error);
      return withCors(
        Response.json({ error: "INTERNAL_ERROR" }, { status: 500 }),
        corsHeaders,
      );
    }
  },
} satisfies ExportedHandler<RealtimeEnv>;
