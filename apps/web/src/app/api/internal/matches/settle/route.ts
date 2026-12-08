import { NextResponse } from "next/server";
import { getDb, hasDatabaseUrl } from "@/db";
import {
  getInternalSettlementSecret,
  handleMultiplayerSettlement,
} from "@/lib/multiplayer-settlement-service";
import { withRouteErrorBoundary } from "@/lib/route-boundary";

export const POST = withRouteErrorBoundary(async (request: Request) => {
  const rawBody = await request.text();
  const timestampHeader = request.headers.get("x-timestamp");
  const signatureHeader = request.headers.get("x-signature");

  const result = await handleMultiplayerSettlement(
    {
      rawBody,
      timestampHeader,
      signatureHeader,
    },
    {
      db: hasDatabaseUrl() ? getDb() : null,
      settlementSecret: getInternalSettlementSecret(),
    },
  );

  return NextResponse.json(result.body, {
    status: result.status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
});
