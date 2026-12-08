import { NextResponse } from "next/server";
import {
  getRealtimeJwtSecret,
  handleRealtimeTokenRequest,
} from "@/lib/realtime-token-service";
import { getServerSession } from "@/lib/session";

export async function POST(request: Request): Promise<Response> {
  const session = await getServerSession(request.headers);
  const result = await handleRealtimeTokenRequest({
    session,
    jwtSecret: getRealtimeJwtSecret(),
  });

  return NextResponse.json(result.body, {
    status: result.status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
