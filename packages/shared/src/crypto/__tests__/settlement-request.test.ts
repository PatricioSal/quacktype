import { describe, expect, it } from "vitest";
import {
  InternalSettlementRequestSchema,
  buildSignedSettlementRequest,
  verifySettlementSignature,
  type InternalSettlementRequest,
} from "../../index";

describe("buildSignedSettlementRequest", () => {
  const secret = "settlement-contract-secret-123";
  const validPayload: InternalSettlementRequest = {
    matchId: "match-abc-123",
    roomType: "public",
    difficulty: "medium",
    humanPlayerCount: 2,
    pacerBotEnabled: false,
    results: [
      {
        userId: "usr_1",
        wpmTenths: 850,
        grossWpmTenths: 880,
        accuracyBps: 9850,
        durationMs: 24_500,
        wordsTyped: 35,
        placement: 1,
        telemetrySummary: null,
      },
      {
        userId: "usr_2",
        wpmTenths: 740,
        grossWpmTenths: 760,
        accuracyBps: 9600,
        durationMs: 28_000,
        wordsTyped: 35,
        placement: 2,
        telemetrySummary: null,
      },
    ],
  };

  it("serializes payload and returns Content-Type, X-Timestamp, and X-Signature headers that verify cleanly", async () => {
    const nowMs = 1_733_500_000_123;
    const req = await buildSignedSettlementRequest(validPayload, secret, nowMs);

    expect(req.headers["Content-Type"]).toBe("application/json");
    expect(req.headers["X-Timestamp"]).toBe(String(nowMs));
    expect(req.headers["X-Signature"]).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(InternalSettlementRequestSchema.parse(JSON.parse(req.body))).toEqual(
      validPayload,
    );

    const verification = await verifySettlementSignature(
      req.body,
      req.headers["X-Timestamp"]!,
      req.headers["X-Signature"]!,
      secret,
      nowMs,
    );
    expect(verification).toEqual({ valid: true, timestampMs: nowMs });
  });

  it("rejects empty secret or invalid settlement payload", async () => {
    await expect(
      buildSignedSettlementRequest(validPayload, "", 1_733_500_000_000),
    ).rejects.toThrow();

    const invalidPayload = {
      ...validPayload,
      results: [],
    } as InternalSettlementRequest;
    await expect(
      buildSignedSettlementRequest(invalidPayload, secret, 1_733_500_000_000),
    ).rejects.toThrow();
  });
});
