const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

const SHA256_HEX_REGEX = /^[0-9a-fA-F]{64}$/;
const BASE64URL_REGEX = /^[A-Za-z0-9_-]+$/;

function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto SubtleCrypto is unavailable in this runtime");
  }
  return subtle;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return getSubtleCrypto().importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!SHA256_HEX_REGEX.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function encodeBase64Url(input: string): string {
  const bytes = textEncoder.encode(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function decodeBase64Url(encoded: string): string | null {
  if (!BASE64URL_REGEX.test(encoded) || encoded.length % 4 === 1) {
    return null;
  }
  const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const paddingNeeded = (4 - (base64.length % 4)) % 4;
  const padded = base64 + "=".repeat(paddingNeeded);

  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return textDecoder.decode(bytes);
  } catch {
    return null;
  }
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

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
  const key = await importHmacKey(secret);
  const signature = await getSubtleCrypto().sign(
    "HMAC",
    key,
    textEncoder.encode(payload),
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
  const providedBytes = hexToBytes(signatureHex);
  if (!providedBytes) {
    return false;
  }
  const key = await importHmacKey(secret);
  const expectedBuffer = await getSubtleCrypto().sign(
    "HMAC",
    key,
    textEncoder.encode(payload),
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

  const decoded = decodeBase64Url(payloadSegment);
  if (decoded === null) {
    return null;
  }

  try {
    return JSON.parse(decoded) as T;
  } catch {
    return null;
  }
}
