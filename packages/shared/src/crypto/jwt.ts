import {
  RealtimeJwtPayloadSchema,
  type RealtimeJwtPayload,
} from "../schemas/multiplayer";
import {
  decodeBytesBase64Url,
  decodeJsonBase64Url,
  encodeBase64Url,
  encodeBytesBase64Url,
  getSubtleCrypto,
  importHmacKey,
  utf8Encoder,
} from "./encoding";
import { signHmacSha256, verifyHmacSha256 } from "./hmac";

export const REALTIME_JWT_TTL_SECONDS = 600;
export const SETTLEMENT_TIMESTAMP_WINDOW_MS = 60_000;

const TIMESTAMP_DIGITS_REGEX = /^\d+$/;
const SIGNATURE_PREFIX = "sha256=";

/**
 * Signs a short-lived HS256 JWT for authenticating a user's WebSocket hello with RoomDO.
 */
export async function signRealtimeJwt(
  payload: Omit<RealtimeJwtPayload, "iat" | "exp">,
  secret: string,
  options?: { nowSec?: number; ttlSec?: number },
): Promise<string> {
  if (!secret) {
    throw new Error("JWT secret must not be empty");
  }

  const nowSec = Math.floor(options?.nowSec ?? Date.now() / 1000);
  const ttlSec = Math.floor(options?.ttlSec ?? REALTIME_JWT_TTL_SECONDS);
  if (!Number.isFinite(nowSec) || nowSec < 0) {
    throw new Error("nowSec must be a non-negative finite number");
  }
  if (!Number.isFinite(ttlSec) || ttlSec <= 0) {
    throw new Error("ttlSec must be a positive finite number");
  }

  const fullPayload = RealtimeJwtPayloadSchema.parse({
    ...payload,
    iat: nowSec,
    exp: nowSec + ttlSec,
  });

  const headerSegment = encodeBase64Url(
    JSON.stringify({ alg: "HS256", typ: "JWT" }),
  );
  const payloadSegment = encodeBase64Url(JSON.stringify(fullPayload));
  const signingInput = `${headerSegment}.${payloadSegment}`;

  const key = await importHmacKey(secret, ["sign"]);
  const signatureBuffer = await getSubtleCrypto().sign(
    "HMAC",
    key,
    utf8Encoder.encode(signingInput),
  );
  const signatureSegment = encodeBytesBase64Url(
    new Uint8Array(signatureBuffer),
  );

  return `${signingInput}.${signatureSegment}`;
}

/**
 * Verifies an HS256 realtime JWT using Web Crypto and enforces schema + expiration checks.
 * Returns null on any invalid header, signature, payload, or expired token.
 */
export async function verifyRealtimeJwt(
  token: string,
  secret: string,
  options?: { nowSec?: number },
): Promise<RealtimeJwtPayload | null> {
  if (!token || !secret) {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }
  const [headerSegment, payloadSegment, signatureSegment] = parts as [
    string,
    string,
    string,
  ];
  if (!headerSegment || !payloadSegment || !signatureSegment) {
    return null;
  }

  const header = decodeJsonBase64Url(headerSegment);
  if (
    typeof header !== "object" ||
    header === null ||
    !("alg" in header) ||
    (header as { alg: unknown }).alg !== "HS256" ||
    ("typ" in header &&
      (header as { typ: unknown }).typ !== undefined &&
      (header as { typ: unknown }).typ !== "JWT")
  ) {
    return null;
  }

  const signatureBytes = decodeBytesBase64Url(signatureSegment);
  if (!signatureBytes || signatureBytes.length !== 32) {
    return null;
  }

  const key = await importHmacKey(secret, ["verify"]);
  const signingInputBytes = utf8Encoder.encode(
    `${headerSegment}.${payloadSegment}`,
  );
  const signatureOk = await getSubtleCrypto().verify(
    "HMAC",
    key,
    new Uint8Array(signatureBytes),
    signingInputBytes,
  );
  if (!signatureOk) {
    return null;
  }

  const rawPayload = decodeJsonBase64Url(payloadSegment);
  const parsed = RealtimeJwtPayloadSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return null;
  }

  const nowSec = Math.floor(options?.nowSec ?? Date.now() / 1000);
  if (
    !Number.isFinite(nowSec) ||
    parsed.data.iat > parsed.data.exp ||
    nowSec >= parsed.data.exp
  ) {
    return null;
  }

  return parsed.data;
}

/**
 * Signs an internal settlement request body as `X-Timestamp` + `X-Signature: sha256=<hex>`.
 */
export async function signSettlementPayload(
  rawBody: string,
  secret: string,
  timestampMs?: number,
): Promise<{ timestamp: string; signature: string }> {
  const effectiveTs = Math.trunc(timestampMs ?? Date.now());
  if (!Number.isSafeInteger(effectiveTs) || effectiveTs < 0) {
    throw new Error("timestampMs must be a non-negative safe integer");
  }
  const timestamp = String(effectiveTs);
  const hex = await signHmacSha256(`${timestamp}.${rawBody}`, secret);
  return {
    timestamp,
    signature: `${SIGNATURE_PREFIX}${hex}`,
  };
}

export type SettlementVerificationResult =
  | { valid: true; timestampMs: number }
  | {
      valid: false;
      reason:
        | "MISSING_HEADERS"
        | "INVALID_TIMESTAMP"
        | "EXPIRED_TIMESTAMP"
        | "INVALID_SIGNATURE";
    };

/**
 * Verifies an internal settlement request's timestamp replay window (±60_000 ms) and HMAC signature.
 */
export async function verifySettlementSignature(
  rawBody: string,
  timestampHeader: string | null,
  signatureHeader: string | null,
  secret: string,
  nowMs?: number,
): Promise<SettlementVerificationResult> {
  const trimmedTs = timestampHeader?.trim() ?? "";
  const trimmedSig = signatureHeader?.trim() ?? "";

  if (!trimmedTs || !trimmedSig) {
    return { valid: false, reason: "MISSING_HEADERS" };
  }

  if (!TIMESTAMP_DIGITS_REGEX.test(trimmedTs)) {
    return { valid: false, reason: "INVALID_TIMESTAMP" };
  }

  const timestampMs = Number.parseInt(trimmedTs, 10);
  if (!Number.isSafeInteger(timestampMs) || timestampMs < 0) {
    return { valid: false, reason: "INVALID_TIMESTAMP" };
  }

  const effectiveNowMs = Math.trunc(nowMs ?? Date.now());
  if (Math.abs(effectiveNowMs - timestampMs) > SETTLEMENT_TIMESTAMP_WINDOW_MS) {
    return { valid: false, reason: "EXPIRED_TIMESTAMP" };
  }

  if (!trimmedSig.startsWith(SIGNATURE_PREFIX)) {
    return { valid: false, reason: "INVALID_SIGNATURE" };
  }

  const hex = trimmedSig.slice(SIGNATURE_PREFIX.length);
  const valid = await verifyHmacSha256(`${trimmedTs}.${rawBody}`, hex, secret);
  if (!valid) {
    return { valid: false, reason: "INVALID_SIGNATURE" };
  }

  return { valid: true, timestampMs };
}
