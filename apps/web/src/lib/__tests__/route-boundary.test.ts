// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { withRouteErrorBoundary } from "../route-boundary";

describe("withRouteErrorBoundary", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("route boundary returns JSON 500", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    const wrapped = withRouteErrorBoundary(async () => {
      throw new Error("Sensitive database connection string leaked here");
    });

    const res = await wrapped(
      new Request("http://localhost:3000/api/profile", { method: "GET" }),
    );

    expect(res.status).toBe(500);
    expect(res.headers.get("content-type")).toContain("application/json");
    const body = await res.json();
    expect(body).toEqual({ error: "INTERNAL_ERROR" });
    expect(JSON.stringify(body)).not.toContain("Sensitive database");
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
  });

  it("passes through normal responses unchanged", async () => {
    const wrapped = withRouteErrorBoundary(async () => {
      return Response.json(
        { ok: true },
        { status: 201, headers: { "X-Custom": "yes" } },
      );
    });

    const res = await wrapped(new Request("http://localhost:3000/api/test"));
    expect(res.status).toBe(201);
    expect(res.headers.get("X-Custom")).toBe("yes");
    await expect(res.json()).resolves.toEqual({ ok: true });
  });
});
