import { describe, expect, it } from "vitest";
import {
  createSignedToken,
  signHmacSha256,
  verifyHmacSha256,
  verifySignedToken,
} from "../hmac";

describe("Web Crypto HMAC-SHA256 helpers", () => {
  const secret = "super-secret-signing-key-phase-2";

  it("signs and verifies a payload round-trip with lowercase hex digest", async () => {
    const payload = "session-123:user-456:easy:42";
    const signature = await signHmacSha256(payload, secret);

    expect(signature).toMatch(/^[0-9a-f]{64}$/);
    await expect(verifyHmacSha256(payload, signature, secret)).resolves.toBe(
      true,
    );
  });

  it("produces deterministic signatures for identical payload and secret", async () => {
    const sig1 = await signHmacSha256("hello world", secret);
    const sig2 = await signHmacSha256("hello world", secret);
    expect(sig1).toBe(sig2);
  });

  it("returns false for tampered payload", async () => {
    const payload = "amount=100&user=alice";
    const signature = await signHmacSha256(payload, secret);

    await expect(
      verifyHmacSha256("amount=999&user=alice", signature, secret),
    ).resolves.toBe(false);
  });

  it("returns false for wrong secret", async () => {
    const payload = "session-123";
    const signature = await signHmacSha256(payload, secret);

    await expect(
      verifyHmacSha256(payload, signature, "wrong-secret"),
    ).resolves.toBe(false);
  });

  it("returns false cleanly for malformed, odd-length, non-hex, wrong-length signatures, or empty secret", async () => {
    const payload = "session-123";
    const validSig = await signHmacSha256(payload, secret);

    await expect(verifyHmacSha256(payload, "", secret)).resolves.toBe(false);
    await expect(verifyHmacSha256(payload, "abc", secret)).resolves.toBe(false);
    await expect(
      verifyHmacSha256(payload, validSig.slice(0, 63), secret),
    ).resolves.toBe(false);
    await expect(
      verifyHmacSha256(payload, `${validSig}00`, secret),
    ).resolves.toBe(false);
    await expect(
      verifyHmacSha256(payload, "z".repeat(64), secret),
    ).resolves.toBe(false);
    await expect(verifyHmacSha256(payload, validSig, "")).resolves.toBe(false);
  });

  it("throws when signing with an empty secret", async () => {
    await expect(signHmacSha256("payload", "")).rejects.toThrow();
    await expect(createSignedToken({ ok: true }, "")).rejects.toThrow();
  });

  it("round-trips JSON payloads including UTF-8 characters via createSignedToken and verifySignedToken", async () => {
    const data = {
      sessionId: "550e8400-e29b-41d4-a716-446655440000",
      displayName: "Patryk — Żółć 🚀 日本語",
      difficulty: "hard" as const,
      promptSeed: 123456,
      issuedAt: 1733400000000,
    };

    const token = await createSignedToken(data, secret);
    const parts = token.split(".");
    expect(parts).toHaveLength(2);
    expect(parts[0]).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(parts[1]).toMatch(/^[0-9a-f]{64}$/);

    const verified = await verifySignedToken<typeof data>(token, secret);
    expect(verified).toEqual(data);
  });

  it("returns null when token payload segment or signature segment is tampered or malformed", async () => {
    const token = await createSignedToken({ userId: "u1", score: 100 }, secret);
    const [payloadSeg, sigSeg] = token.split(".") as [string, string];

    const tamperedPayload = `${payloadSeg.slice(0, -1)}${payloadSeg.endsWith("A") ? "B" : "A"}`;
    await expect(
      verifySignedToken(`${tamperedPayload}.${sigSeg}`, secret),
    ).resolves.toBeNull();

    const tamperedSig = `${sigSeg.slice(0, -1)}${sigSeg.endsWith("0") ? "1" : "0"}`;
    await expect(
      verifySignedToken(`${payloadSeg}.${tamperedSig}`, secret),
    ).resolves.toBeNull();

    await expect(verifySignedToken(token, "wrong-secret")).resolves.toBeNull();
    await expect(verifySignedToken(token, "")).resolves.toBeNull();
    await expect(verifySignedToken("not-a-token", secret)).resolves.toBeNull();
    await expect(verifySignedToken("a.b.c", secret)).resolves.toBeNull();
    await expect(verifySignedToken("", secret)).resolves.toBeNull();
  });

  it("returns null if valid HMAC signs non-JSON payload", async () => {
    const raw = "bm90LWpzb24"; // base64url("not-json")
    const sig = await signHmacSha256(raw, secret);
    await expect(verifySignedToken(`${raw}.${sig}`, secret)).resolves.toBeNull();
  });
});
