import { NextResponse } from "next/server";

export type RouteHandler<TArgs extends unknown[] = [Request]> = (
  ...args: TArgs
) => Promise<Response> | Response;

/**
 * Wraps an API route handler so unhandled exceptions are logged server-side
 * and returned as a structured JSON 500 response without leaking internal details.
 */
export function withRouteErrorBoundary(
  handler: (request: Request) => Promise<Response> | Response,
): (request: Request) => Promise<Response>;
export function withRouteErrorBoundary<TArgs extends unknown[]>(
  handler: RouteHandler<TArgs>,
): (...args: TArgs) => Promise<Response>;
export function withRouteErrorBoundary<TArgs extends unknown[]>(
  handler: RouteHandler<TArgs>,
): (...args: TArgs) => Promise<Response> {
  return async (...args: TArgs): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (error) {
      console.error("[api] Unhandled route error:", error);
      return NextResponse.json(
        { error: "INTERNAL_ERROR" },
        {
          status: 500,
          headers: {
            "Cache-Control": "no-store",
          },
        },
      );
    }
  };
}
