import {
  REALTIME_JWT_TTL_SECONDS,
  signRealtimeJwt,
  type PlayerBadge,
  type RealtimeTokenResponse,
} from "@typing-game/shared";
import { resolveDisplayName } from "./display-name";
import { resolveServiceSecret } from "./request-guards";
import type { AuthenticatedUser } from "./session";

export type RealtimeJwtEnv = Readonly<Record<string, string | undefined>>;

export interface RealtimeTokenRequestDeps {
  session: AuthenticatedUser | null;
  jwtSecret: string | null | undefined;
  cyberDuckUnlocked?: boolean;
  badge?: PlayerBadge | null;
  nowSec?: number;
}

export type RealtimeTokenServiceResult =
  | { status: 200; body: RealtimeTokenResponse }
  | { status: 401 | 503; body: { error: string } };

/**
 * Resolves the shared HS256 realtime JWT secret from environment variables.
 */
export function getRealtimeJwtSecret(
  env: RealtimeJwtEnv = process.env,
): string | null {
  return resolveServiceSecret(
    env.REALTIME_JWT_SECRET,
    env.NODE_ENV ?? process.env.NODE_ENV,
  );
}

/**
 * Mints a short-lived HS256 realtime JWT for an authenticated user session.
 */
export async function handleRealtimeTokenRequest(
  deps: RealtimeTokenRequestDeps,
): Promise<RealtimeTokenServiceResult> {
  if (!deps.session) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }

  const jwtSecret = resolveServiceSecret(deps.jwtSecret);
  if (!jwtSecret) {
    return { status: 503, body: { error: "REALTIME_AUTH_NOT_CONFIGURED" } };
  }

  const nowSec = Math.floor(deps.nowSec ?? Date.now() / 1000);
  const token = await signRealtimeJwt(
    {
      sub: deps.session.id,
      name: resolveDisplayName(deps.session.displayName),
      isGuest: false,
      plan: deps.session.plan,
      role: deps.session.role,
      ...(deps.cyberDuckUnlocked ? { cyberDuckUnlocked: true } : {}),
      ...(deps.badge ? { badge: deps.badge } : {}),
    },
    jwtSecret,
    { nowSec },
  );

  return {
    status: 200,
    body: {
      token,
      expiresAt: (nowSec + REALTIME_JWT_TTL_SECONDS) * 1000,
    },
  };
}
