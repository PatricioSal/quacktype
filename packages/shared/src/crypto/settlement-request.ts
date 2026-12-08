import {
  InternalSettlementRequestSchema,
  type InternalSettlementRequest,
} from "../schemas/multiplayer";
import { signSettlementPayload } from "./jwt";

/**
 * Validates, serializes, and signs an internal match settlement HTTP request.
 */
export async function buildSignedSettlementRequest(
  payload: InternalSettlementRequest,
  secret: string,
  nowMs?: number,
): Promise<{ body: string; headers: Record<string, string> }> {
  const parsed = InternalSettlementRequestSchema.parse(payload);
  const body = JSON.stringify(parsed);
  const { timestamp, signature } = await signSettlementPayload(
    body,
    secret,
    nowMs,
  );
  return {
    body,
    headers: {
      "Content-Type": "application/json",
      "X-Timestamp": timestamp,
      "X-Signature": signature,
    },
  };
}
