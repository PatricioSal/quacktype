import {
  MIN_RANKED_ACCURACY_BPS,
  SinglePlayerBeginRequestSchema,
  SinglePlayerBeginTokenPayloadSchema,
  SinglePlayerFinishRequestSchema,
  SinglePlayerStartRequestSchema,
  SinglePlayerTokenPayloadSchema,
  calculateMetrics,
  createSignedToken,
  generatePrompt,
  verifySignedToken,
  type SinglePlayerBeginResponse,
  type SinglePlayerBeginTokenPayload,
  type SinglePlayerFinishResponse,
  type SinglePlayerStartResponse,
  type SinglePlayerTokenPayload,
} from "@typing-game/shared";
import type { AppDatabase } from "../db";
import { settleMatchResult } from "../db/settlement";
import type { AuthenticatedUser } from "./session";

export const SINGLEPLAYER_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
export const BEGIN_LATENCY_SLACK_MS = 5_000;
export const FINISH_AFTER_BEGIN_TTL_MS = 30 * 60 * 1000;
export const MIN_SINGLEPLAYER_DURATION_MS = 500;

export type ServiceErrorStatus = 400 | 401 | 403 | 409 | 503;

export type ServiceResult<T> =
  | { status: 200; body: T }
  | { status: ServiceErrorStatus; body: { error: string } };

export type SessionIdentity = Pick<AuthenticatedUser, "id">;

export interface SinglePlayerStartDeps {
  session: SessionIdentity | null;
  signingSecret: string | null | undefined;
  nowMs?: number;
  generateSessionId?: () => string;
  generateSeed?: () => number;
}

export interface SinglePlayerBeginDeps {
  session: SessionIdentity | null;
  signingSecret: string | null | undefined;
  nowMs?: number;
}

export interface SinglePlayerFinishDeps {
  db: AppDatabase | null;
  session: SessionIdentity | null;
  signingSecret: string | null | undefined;
  nowMs?: number;
}

export type SinglePlayerSigningEnv = Readonly<
  Record<string, string | undefined>
>;

export function getSinglePlayerSigningSecret(
  env: SinglePlayerSigningEnv = process.env,
): string | null {
  const dedicated = env.SINGLEPLAYER_SIGNING_SECRET?.trim();
  if (dedicated) {
    return dedicated;
  }
  const fallback = env.BETTER_AUTH_SECRET?.trim();
  if (fallback) {
    return fallback;
  }
  return null;
}

function defaultGenerateSeed(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return (buf[0] ?? 1) >>> 0;
}

export async function handleSinglePlayerStart(
  rawBody: unknown,
  deps: SinglePlayerStartDeps,
): Promise<ServiceResult<SinglePlayerStartResponse>> {
  if (!deps.session) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }

  const parsed = SinglePlayerStartRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return { status: 400, body: { error: "INVALID_REQUEST" } };
  }

  const signingSecret = deps.signingSecret?.trim();
  if (!signingSecret) {
    return { status: 503, body: { error: "SIGNING_NOT_CONFIGURED" } };
  }

  const sessionId = (deps.generateSessionId ?? (() => crypto.randomUUID()))();
  const promptSeed = (deps.generateSeed ?? defaultGenerateSeed)() >>> 0;
  const issuedAt = Math.max(0, Math.trunc(deps.nowMs ?? Date.now()));

  const payload: SinglePlayerTokenPayload = {
    sessionId,
    userId: deps.session.id,
    difficulty: parsed.data.difficulty,
    promptSeed,
    issuedAt,
  };

  const token = await createSignedToken(payload, signingSecret);

  return {
    status: 200,
    body: {
      token,
      sessionId,
      difficulty: parsed.data.difficulty,
      promptSeed,
      issuedAt,
    },
  };
}

/**
 * Records the authoritative start-of-typing checkpoint for a previously issued
 * single-player sprint token and returns a signed begin token.
 */
export async function handleSinglePlayerBegin(
  rawBody: unknown,
  deps: SinglePlayerBeginDeps,
): Promise<ServiceResult<SinglePlayerBeginResponse>> {
  if (!deps.session) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }

  const parsedBody = SinglePlayerBeginRequestSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return { status: 400, body: { error: "INVALID_REQUEST" } };
  }

  const signingSecret = deps.signingSecret?.trim();
  if (!signingSecret) {
    return { status: 503, body: { error: "SIGNING_NOT_CONFIGURED" } };
  }

  const verifiedPayload = await verifySignedToken<unknown>(
    parsedBody.data.token,
    signingSecret,
  );
  if (verifiedPayload === null) {
    return { status: 400, body: { error: "INVALID_TOKEN" } };
  }

  const parsedToken = SinglePlayerTokenPayloadSchema.safeParse(verifiedPayload);
  if (!parsedToken.success) {
    return { status: 400, body: { error: "INVALID_TOKEN" } };
  }

  const tokenPayload = parsedToken.data;
  if (tokenPayload.userId !== deps.session.id) {
    return { status: 403, body: { error: "TOKEN_USER_MISMATCH" } };
  }

  const now = Math.max(0, Math.trunc(deps.nowMs ?? Date.now()));
  const elapsedSinceIssuedMs = now - tokenPayload.issuedAt;
  if (elapsedSinceIssuedMs < -BEGIN_LATENCY_SLACK_MS) {
    return { status: 400, body: { error: "INVALID_TOKEN" } };
  }
  if (elapsedSinceIssuedMs > SINGLEPLAYER_TOKEN_TTL_MS) {
    return { status: 400, body: { error: "TOKEN_EXPIRED" } };
  }

  const beginPayload: SinglePlayerBeginTokenPayload = {
    sessionId: tokenPayload.sessionId,
    userId: deps.session.id,
    beganAt: now,
  };
  const beginToken = await createSignedToken(beginPayload, signingSecret);

  return {
    status: 200,
    body: { beginToken },
  };
}

export async function handleSinglePlayerFinish(
  rawBody: unknown,
  deps: SinglePlayerFinishDeps,
): Promise<ServiceResult<SinglePlayerFinishResponse>> {
  if (!deps.session) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }

  const parsedBody = SinglePlayerFinishRequestSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return { status: 400, body: { error: "INVALID_REQUEST" } };
  }

  const signingSecret = deps.signingSecret?.trim();
  if (!signingSecret) {
    return { status: 503, body: { error: "SIGNING_NOT_CONFIGURED" } };
  }

  const body = parsedBody.data;
  const verifiedPayload = await verifySignedToken<unknown>(
    body.token,
    signingSecret,
  );
  if (verifiedPayload === null) {
    return { status: 400, body: { error: "INVALID_TOKEN" } };
  }

  const parsedToken = SinglePlayerTokenPayloadSchema.safeParse(verifiedPayload);
  if (!parsedToken.success) {
    return { status: 400, body: { error: "INVALID_TOKEN" } };
  }

  const tokenPayload = parsedToken.data;

  // Review Focus #1: Cross-user token ownership check
  if (tokenPayload.userId !== deps.session.id) {
    return { status: 403, body: { error: "TOKEN_USER_MISMATCH" } };
  }

  const verifiedBeginPayload = await verifySignedToken<unknown>(
    body.beginToken,
    signingSecret,
  );
  if (verifiedBeginPayload === null) {
    return { status: 400, body: { error: "INVALID_BEGIN_TOKEN" } };
  }

  const parsedBeginToken =
    SinglePlayerBeginTokenPayloadSchema.safeParse(verifiedBeginPayload);
  if (!parsedBeginToken.success) {
    return { status: 400, body: { error: "INVALID_BEGIN_TOKEN" } };
  }

  const beginPayload = parsedBeginToken.data;
  if (beginPayload.userId !== deps.session.id) {
    return { status: 403, body: { error: "TOKEN_USER_MISMATCH" } };
  }
  if (beginPayload.sessionId !== tokenPayload.sessionId) {
    return { status: 400, body: { error: "TOKEN_SESSION_MISMATCH" } };
  }

  // Review Focus #2: Start/begin token expiry & authoritative begin-checkpoint duration bounds
  const now = Math.trunc(deps.nowMs ?? Date.now());
  const elapsedSinceIssuedMs = now - tokenPayload.issuedAt;
  if (elapsedSinceIssuedMs < -BEGIN_LATENCY_SLACK_MS) {
    return { status: 400, body: { error: "INVALID_TOKEN" } };
  }
  if (elapsedSinceIssuedMs > SINGLEPLAYER_TOKEN_TTL_MS) {
    return { status: 400, body: { error: "TOKEN_EXPIRED" } };
  }

  const elapsedSinceBeginMs = now - beginPayload.beganAt;
  if (
    elapsedSinceBeginMs < 0 ||
    elapsedSinceBeginMs > FINISH_AFTER_BEGIN_TTL_MS
  ) {
    return { status: 400, body: { error: "TOKEN_EXPIRED" } };
  }

  if (
    body.clientDurationMs < MIN_SINGLEPLAYER_DURATION_MS ||
    body.clientDurationMs > elapsedSinceBeginMs + BEGIN_LATENCY_SLACK_MS
  ) {
    return { status: 400, body: { error: "INVALID_DURATION" } };
  }

  const effectiveDurationMs = Math.max(
    body.clientDurationMs,
    elapsedSinceBeginMs - BEGIN_LATENCY_SLACK_MS,
  );
  if (effectiveDurationMs < MIN_SINGLEPLAYER_DURATION_MS) {
    return { status: 400, body: { error: "INVALID_DURATION" } };
  }

  // Review Focus #2: Reconstruct deterministic prompt & validate character/keystroke counts
  const prompt = generatePrompt(
    tokenPayload.difficulty,
    tokenPayload.promptSeed,
  );
  const minRequiredChars = Math.max(1, 2 * prompt.words.length - 1);
  if (
    body.totalTypedChars < minRequiredChars ||
    body.totalKeystrokes < minRequiredChars
  ) {
    return { status: 400, body: { error: "INCOMPLETE_SPRINT" } };
  }

  if (
    body.correctChars > prompt.text.length ||
    body.correctChars > body.totalTypedChars ||
    body.totalTypedChars > prompt.text.length * 10 ||
    body.totalKeystrokes > prompt.text.length * 10
  ) {
    return { status: 400, body: { error: "INVALID_CHAR_COUNT" } };
  }

  if (
    body.correctKeystrokes > body.totalKeystrokes ||
    (body.correctChars > 0 && body.totalKeystrokes === 0)
  ) {
    return { status: 400, body: { error: "INVALID_KEYSTROKE_COUNT" } };
  }

  if (!deps.db) {
    return { status: 503, body: { error: "DATABASE_NOT_CONFIGURED" } };
  }

  // Authoritative server-side scoring using effectiveDurationMs
  const metrics = calculateMetrics({
    correctChars: body.correctChars,
    totalTypedChars: body.totalTypedChars,
    correctKeystrokes: body.correctKeystrokes,
    totalKeystrokes: body.totalKeystrokes,
    elapsedMs: effectiveDurationMs,
  });

  const flagged = !metrics.isPlausible;
  const flagReason = flagged ? "IMPLAUSIBLE_WPM" : null;
  const isRanked =
    metrics.accuracyBps >= MIN_RANKED_ACCURACY_BPS && !flagged;

  // Review Focus #1: Atomic settlement + replay protection
  const settlement = await settleMatchResult(deps.db, {
    matchId: tokenPayload.sessionId,
    userId: deps.session.id,
    mode: "single",
    roomType: "solo",
    difficulty: tokenPayload.difficulty,
    isRanked,
    wpmTenths: metrics.wpmTenths,
    grossWpmTenths: metrics.grossWpmTenths,
    accuracyBps: metrics.accuracyBps,
    durationMs: Math.round(effectiveDurationMs),
    wordsTyped: prompt.words.length,
    flagged,
    flagReason,
    telemetrySummary: body.telemetrySummary ?? null,
    achievedAt: new Date(now),
  });

  if (settlement.alreadySettled) {
    return { status: 409, body: { error: "ALREADY_SETTLED" } };
  }

  return {
    status: 200,
    body: {
      settled: true,
      alreadySettled: false,
      matchId: settlement.matchId,
      isNewPersonalBest: settlement.isNewPersonalBest,
      isRanked: settlement.isRanked,
      flagged: settlement.flagged,
      flagReason,
      wpmTenths: metrics.wpmTenths,
      grossWpmTenths: metrics.grossWpmTenths,
      accuracyBps: metrics.accuracyBps,
    },
  };
}
