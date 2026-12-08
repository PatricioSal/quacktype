import { describe, expect, it } from "vitest";
import {
  REALTIME_JWT_TTL_SECONDS,
  SETTLEMENT_TIMESTAMP_WINDOW_MS,
  signRealtimeJwt,
  signSettlementPayload,
  verifyRealtimeJwt,
  verifySettlementSignature,
} from "../jwt";

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64Url(encoded: string): string {
  const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

describe("HS256 Realtime JWT helpers", () => {
  const secret = "phase-3-realtime-jwt-secret-key";
  const basePayload = {
    sub: "user_123",
    name: "SpeedyFox",
    isGuest: false as const,
    plan: "pro" as const,
    role: "user" as const,
  };

  it("signs a 3-segment HS256 JWT with 10-minute TTL and verifies it cleanly", async () => {
    expect(REALTIME_JWT_TTL_SECONDS).toBe(600);
    const nowSec = 1_733_500_000;

    const token = await signRealtimeJwt(basePayload, secret, { nowSec });
    const parts = token.split(".");
    expect(parts).toHaveLength(3);

    const headerJson = JSON.parse(fromBase64Url(parts[0]!));
    expect(headerJson).toEqual({ alg: "HS256", typ: "JWT" });

    const verified = await verifyRealtimeJwt(token, secret, {
      nowSec: nowSec + 599,
    });
    expect(verified).toEqual({
      ...basePayload,
      iat: nowSec,
      exp: nowSec + 600,
    });
  });

  it("returns null for expired tokens (nowSec >= exp)", async () => {
    const nowSec = 1_733_500_000;
    const token = await signRealtimeJwt(basePayload, secret, { nowSec });

    await expect(
      verifyRealtimeJwt(token, secret, { nowSec: nowSec + 600 }),
    ).resolves.toBeNull();
    await expect(
      verifyRealtimeJwt(token, secret, { nowSec: nowSec + 601 }),
    ).resolves.toBeNull();
  });

  it("returns null for tampered payload, wrong secret, malformed tokens, or alg=none", async () => {
    const nowSec = 1_733_500_000;
    const token = await signRealtimeJwt(basePayload, secret, { nowSec });
    const [headerSeg, payloadSeg, sigSeg] = token.split(".") as [
      string,
      string,
      string,
    ];

    // Tampered payload
    const tamperedPayload = toBase64Url(
      JSON.stringify({
        ...basePayload,
        role: "admin",
        iat: nowSec,
        exp: nowSec + 600,
      }),
    );
    await expect(
      verifyRealtimeJwt(`${headerSeg}.${tamperedPayload}.${sigSeg}`, secret, {
        nowSec,
      }),
    ).resolves.toBeNull();

    // Wrong secret
    await expect(
      verifyRealtimeJwt(token, "wrong-secret", { nowSec }),
    ).resolves.toBeNull();

    // alg: none attack
    const noneHeader = toBase64Url(JSON.stringify({ alg: "none", typ: "JWT" }));
    await expect(
      verifyRealtimeJwt(`${noneHeader}.${payloadSeg}.`, secret, { nowSec }),
    ).resolves.toBeNull();
    await expect(
      verifyRealtimeJwt(`${noneHeader}.${payloadSeg}.${sigSeg}`, secret, {
        nowSec,
      }),
    ).resolves.toBeNull();

    // Malformed tokens / empty secret
    await expect(
      verifyRealtimeJwt("", secret, { nowSec }),
    ).resolves.toBeNull();
    await expect(
      verifyRealtimeJwt("only.two", secret, { nowSec }),
    ).resolves.toBeNull();
    await expect(
      verifyRealtimeJwt("a.b.c.d", secret, { nowSec }),
    ).resolves.toBeNull();
    await expect(
      verifyRealtimeJwt(token, "", { nowSec }),
    ).resolves.toBeNull();
    await expect(signRealtimeJwt(basePayload, "", { nowSec })).rejects.toThrow();
  });

  it("round-trips UTF-8 display names cleanly in HS256 JWTs", async () => {
    const nowSec = 1_733_500_000;
    const utf8Payload = {
      ...basePayload,
      name: "Patryk — Żółć 🚀",
    };
    const token = await signRealtimeJwt(utf8Payload, secret, { nowSec });
    const verified = await verifyRealtimeJwt(token, secret, { nowSec });
    expect(verified).toEqual({
      ...utf8Payload,
      iat: nowSec,
      exp: nowSec + 600,
    });
  });
});

describe("Settlement HMAC timestamped signing helpers", () => {
  const secret = "internal-settlement-secret";
  const rawBody = JSON.stringify({
    matchId: "match_1",
    roomType: "public",
    difficulty: "easy",
    humanPlayerCount: 2,
    pacerBotEnabled: false,
    results: [],
  });

  it("signs and verifies within the ±60_000 ms window", async () => {
    expect(SETTLEMENT_TIMESTAMP_WINDOW_MS).toBe(60_000);
    const tsMs = 1_733_500_000_000;

    const { timestamp, signature } = await signSettlementPayload(
      rawBody,
      secret,
      tsMs,
    );
    expect(timestamp).toBe(String(tsMs));
    expect(signature).toMatch(/^sha256=[0-9a-f]{64}$/);

    await expect(
      verifySettlementSignature(
        rawBody,
        timestamp,
        signature,
        secret,
        tsMs + 60_000,
      ),
    ).resolves.toEqual({ valid: true, timestampMs: tsMs });

    await expect(
      verifySettlementSignature(
        rawBody,
        timestamp,
        signature,
        secret,
        tsMs - 60_000,
      ),
    ).resolves.toEqual({ valid: true, timestampMs: tsMs });
  });

  it("returns EXPIRED_TIMESTAMP outside ±60_000 ms (e.g. ±61_000 ms)", async () => {
    const tsMs = 1_733_500_000_000;
    const { timestamp, signature } = await signSettlementPayload(
      rawBody,
      secret,
      tsMs,
    );

    await expect(
      verifySettlementSignature(
        rawBody,
        timestamp,
        signature,
        secret,
        tsMs + 61_000,
      ),
    ).resolves.toEqual({ valid: false, reason: "EXPIRED_TIMESTAMP" });

    await expect(
      verifySettlementSignature(
        rawBody,
        timestamp,
        signature,
        secret,
        tsMs - 61_000,
      ),
    ).resolves.toEqual({ valid: false, reason: "EXPIRED_TIMESTAMP" });
  });

  it("returns MISSING_HEADERS, INVALID_TIMESTAMP, or INVALID_SIGNATURE appropriately", async () => {
    const tsMs = 1_733_500_000_000;
    const { timestamp, signature } = await signSettlementPayload(
      rawBody,
      secret,
      tsMs,
    );

    await expect(
      verifySettlementSignature(rawBody, null, signature, secret, tsMs),
    ).resolves.toEqual({ valid: false, reason: "MISSING_HEADERS" });
    await expect(
      verifySettlementSignature(rawBody, timestamp, null, secret, tsMs),
    ).resolves.toEqual({ valid: false, reason: "MISSING_HEADERS" });

    await expect(
      verifySettlementSignature(rawBody, "not-a-number", signature, secret, tsMs),
    ).resolves.toEqual({ valid: false, reason: "INVALID_TIMESTAMP" });

    // Tampered body
    await expect(
      verifySettlementSignature(
        `${rawBody} `,
        timestamp,
        signature,
        secret,
        tsMs,
      ),
    ).resolves.toEqual({ valid: false, reason: "INVALID_SIGNATURE" });

    // Missing sha256= prefix
    await expect(
      verifySettlementSignature(
        rawBody,
        timestamp,
        signature.replace("sha256=", ""),
        secret,
        tsMs,
      ),
    ).resolves.toEqual({ valid: false, reason: "INVALID_SIGNATURE" });

    // Wrong secret
    await expect(
      verifySettlementSignature(
        rawBody,
        timestamp,
        signature,
        "wrong-secret",
        tsMs,
      ),
    ).resolves.toEqual({ valid: false, reason: "INVALID_SIGNATURE" });
  });
});
