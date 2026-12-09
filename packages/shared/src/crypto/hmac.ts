import {
  bytesToHex,
  constantTimeEqual,
  decodeJsonBase64Url,
  encodeBase64Url,
  getSubtleCrypto,
  hexToBytes,
  importHmacKey,
  utf8Encoder,
} from "./encoding";

const SHA256_BYTES = 32;

/**
 * Signs a UTF-8 string payload with HMAC-SHA256 using Web Crypto and returns a lowercase hex digest.
 */
export async function signHmacSha256(
  payload: string,
  secret: string,
): Promise<string> {
  if (!secret) {
    throw new Error("HMAC secret must not be empty");
  }
  const key = await importHmacKey(secret, ["sign"]);
  const signature = await getSubtleCrypto().sign(
    "HMAC",
    key,
    utf8Encoder.encode(payload),
  );
  return bytesToHex(new Uint8Array(signature));
}

/**
 * Verifies an HMAC-SHA256 hex digest against a payload using constant-time byte comparison.
 * Returns false cleanly for malformed/non-hex/wrong-length signatures or empty secrets.
 */
export async function verifyHmacSha256(
  payload: string,
  signatureHex: string,
  secret: string,
): Promise<boolean> {
  if (!secret) {
    return false;
  }
  const providedBytes = hexToBytes(signatureHex, SHA256_BYTES);
  if (!providedBytes) {
    return false;
  }
  const key = await importHmacKey(secret, ["sign"]);
  const expectedBuffer = await getSubtleCrypto().sign(
    "HMAC",
    key,
    utf8Encoder.encode(payload),
  );
  const expectedBytes = new Uint8Array(expectedBuffer);
  return constantTimeEqual(expectedBytes, providedBytes);
}

/**
 * Serializes a JSON value as `<base64url(JSON)>.<hex-hmac>` signed with HMAC-SHA256.
 */
export async function createSignedToken<T>(
  data: T,
  secret: string,
): Promise<string> {
  const payloadSegment = encodeBase64Url(JSON.stringify(data));
  const signatureHex = await signHmacSha256(payloadSegment, secret);
  return `${payloadSegment}.${signatureHex}`;
}

/**
 * Verifies a signed token's HMAC first, then decodes and parses its JSON payload.
 * Returns null on any invalid, tampered, or malformed token.
 */
export async function verifySignedToken<T>(
  token: string,
  secret: string,
): Promise<T | null> {
  if (!token || !secret) {
    return null;
  }
  const dotIndex = token.indexOf(".");
  if (dotIndex <= 0 || token.indexOf(".", dotIndex + 1) !== -1) {
    return null;
  }

  const payloadSegment = token.slice(0, dotIndex);
  const signatureHex = token.slice(dotIndex + 1);

  const valid = await verifyHmacSha256(payloadSegment, signatureHex, secret);
  if (!valid) {
    return null;
  }

  return decodeJsonBase64Url(payloadSegment) as T | null;
}
