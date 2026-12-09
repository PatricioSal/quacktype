export const utf8Encoder = new TextEncoder();
export const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

const HEX_REGEX = /^[0-9a-fA-F]+$/;
const BASE64URL_REGEX = /^[A-Za-z0-9_-]+$/;

/**
 * Returns the Web Crypto SubtleCrypto interface or throws when unavailable in the runtime.
 */
export function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto SubtleCrypto is unavailable in this runtime");
  }
  return subtle;
}

/**
 * Imports a raw UTF-8 secret as an HMAC-SHA256 CryptoKey with the requested usages.
 */
export async function importHmacKey(
  secret: string,
  usages: KeyUsage[] = ["sign"],
): Promise<CryptoKey> {
  return getSubtleCrypto().importKey(
    "raw",
    utf8Encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usages,
  );
}

/**
 * Encodes a byte array as lowercase hexadecimal.
 */
export function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}

/**
 * Decodes a hexadecimal string into bytes, returning null on invalid input or byte-length mismatch.
 */
export function hexToBytes(
  hex: string,
  expectedBytes?: number,
): Uint8Array | null {
  if (
    hex.length === 0 ||
    hex.length % 2 !== 0 ||
    !HEX_REGEX.test(hex) ||
    (expectedBytes !== undefined && hex.length !== expectedBytes * 2)
  ) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/**
 * Encodes raw bytes as unpadded base64url.
 */
export function encodeBytesBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * Decodes unpadded base64url text into raw bytes, returning null if malformed.
 */
export function decodeBytesBase64Url(encoded: string): Uint8Array | null {
  if (!BASE64URL_REGEX.test(encoded) || encoded.length % 4 === 1) {
    return null;
  }
  const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const paddingNeeded = (4 - (base64.length % 4)) % 4;
  const padded = base64 + "=".repeat(paddingNeeded);

  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

/**
 * Encodes a UTF-8 string as unpadded base64url.
 */
export function encodeBase64Url(input: string): string {
  return encodeBytesBase64Url(utf8Encoder.encode(input));
}

/**
 * Decodes an unpadded base64url string as strict UTF-8 text, returning null on malformed input.
 */
export function decodeBase64Url(encoded: string): string | null {
  const bytes = decodeBytesBase64Url(encoded);
  if (!bytes) {
    return null;
  }
  try {
    return utf8Decoder.decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Decodes an unpadded base64url UTF-8 JSON string, returning null on invalid encoding or JSON.
 */
export function decodeJsonBase64Url(encoded: string): unknown | null {
  const text = decodeBase64Url(encoded);
  if (text === null) {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/**
 * Compares two byte arrays in constant time with respect to their contents.
 */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}
