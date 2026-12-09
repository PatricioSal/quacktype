// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  assertSameOrigin,
  extractClientIp,
  jsonNoStore,
  resolveServiceSecret,
} from "../request-guards";

describe("assertSameOrigin", () => {
  it("allows requests when Origin host matches request Host", () => {
    const req = new Request("https://typingarena.example/api/account", {
      method: "DELETE",
      headers: {
        Host: "typingarena.example",
        Origin: "https://typingarena.example",
      },
    });
    expect(assertSameOrigin(req)).toBeNull();
  });

  it("allows requests without explicit Host header when Origin matches request URL host", () => {
    const req = new Request("http://localhost:3000/api/preferences", {
      method: "PUT",
      headers: {
        Origin: "http://localhost:3000",
      },
    });
    expect(assertSameOrigin(req)).toBeNull();
  });

  it("rejects 403 when Origin host differs from request Host", async () => {
    const mismatchCases = [
      new Request("https://typingarena.example/api/account", {
        method: "DELETE",
        headers: {
          Host: "typingarena.example",
          Origin: "https://evil.example",
        },
      }),
      new Request("http://localhost:3000/api/singleplayer/start", {
        method: "POST",
        headers: {
          Origin: "http://localhost:3001",
        },
      }),
      new Request("https://typingarena.example/api/realtime/token", {
        method: "POST",
        headers: {
          Host: "typingarena.example",
          Origin: "null",
        },
      }),
      new Request("https://typingarena.example/api/preferences", {
        method: "PUT",
        headers: {
          Host: "typingarena.example",
          Origin: "not-a-valid-origin",
        },
      }),
    ];

    for (const req of mismatchCases) {
      const res = assertSameOrigin(req);
      expect(res).not.toBeNull();
      expect(res!.status).toBe(403);
      await expect(res!.json()).resolves.toEqual({ error: "FORBIDDEN_ORIGIN" });
    }
  });

  it("rejects 403 when Origin is absent and Sec-Fetch-Site is cross-site or same-site", async () => {
    for (const secFetchSite of ["cross-site", "same-site", "CROSS-SITE"]) {
      const req = new Request("https://typingarena.example/api/account", {
        method: "DELETE",
        headers: {
          "Sec-Fetch-Site": secFetchSite,
        },
      });
      const res = assertSameOrigin(req);
      expect(res).not.toBeNull();
      expect(res!.status).toBe(403);
      await expect(res!.json()).resolves.toEqual({ error: "FORBIDDEN_ORIGIN" });
    }
  });

  it("allows when Origin is absent and Sec-Fetch-Site is same-origin, none, or omitted", () => {
    expect(
      assertSameOrigin(
        new Request("http://localhost:3000/api/account", {
          method: "DELETE",
          headers: { "Sec-Fetch-Site": "same-origin" },
        }),
      ),
    ).toBeNull();

    expect(
      assertSameOrigin(
        new Request("http://localhost:3000/api/account", {
          method: "DELETE",
          headers: { "Sec-Fetch-Site": "none" },
        }),
      ),
    ).toBeNull();

    expect(
      assertSameOrigin(
        new Request("http://localhost:3000/api/account", {
          method: "DELETE",
        }),
      ),
    ).toBeNull();
  });
});

describe("extractClientIp", () => {
  it("reads the first value from x-vercel-forwarded-for, x-real-ip, or x-forwarded-for in order", () => {
    expect(
      extractClientIp(
        new Headers({
          "x-vercel-forwarded-for": "198.51.100.1, 10.0.0.1",
          "x-real-ip": "203.0.113.2",
          "x-forwarded-for": "203.0.113.9",
        }),
      ),
    ).toBe("198.51.100.1");

    expect(
      extractClientIp(
        new Headers({
          "x-real-ip": "203.0.113.2",
          "x-forwarded-for": "203.0.113.9, 10.0.0.1",
        }),
      ),
    ).toBe("203.0.113.2");

    expect(
      extractClientIp(
        new Headers({
          "x-forwarded-for": " 203.0.113.9 , 10.0.0.1 ",
        }),
      ),
    ).toBe("203.0.113.9");

    expect(extractClientIp(new Headers())).toBe("unknown");
  });
});

describe("resolveServiceSecret & jsonNoStore", () => {
  it("rejects secrets shorter than 32 chars outside test environments and sets Cache-Control: no-store", async () => {
    expect(resolveServiceSecret("  ", "production")).toBeNull();
    expect(
      resolveServiceSecret("short-secret-31-chars-123456789", "production"),
    ).toBeNull();
    expect(resolveServiceSecret("a".repeat(32), "production")).toBe(
      "a".repeat(32),
    );
    expect(resolveServiceSecret("  short-in-test  ", "test")).toBe(
      "short-in-test",
    );

    const res = jsonNoStore({ ok: true }, { status: 201 });
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    await expect(res.json()).resolves.toEqual({ ok: true });
  });
});
