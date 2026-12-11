import { describe, expect, it } from "vitest";
import { buildContentSecurityPolicy, generateCspNonce } from "../csp";

const TEST_NONCE = "dGVzdC1ub25jZS12YWx1ZQ==";
const EXPECTED_IMG_SRC = [
  "'self'",
  "data:",
  "https://avatars.githubusercontent.com",
  "https://lh3.googleusercontent.com",
];

function parseDirectives(csp: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const part of csp.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [name, ...values] = trimmed.split(/\s+/);
    if (name) {
      map.set(name, values);
    }
  }
  return map;
}

describe("generateCspNonce", () => {
  it("generates unique base64 nonces containing only valid CSP nonce characters", () => {
    const first = generateCspNonce();
    const second = generateCspNonce();

    expect(first).not.toBe(second);
    expect(first).toMatch(/^[A-Za-z0-9+/_-]+={0,2}$/);
    expect(second).toMatch(/^[A-Za-z0-9+/_-]+={0,2}$/);
  });
});

describe("buildContentSecurityPolicy", () => {
  it("uses nonce + strict-dynamic in production script-src, narrows img-src, and allows configured realtime origins", () => {
    const csp = buildContentSecurityPolicy({
      isProd: true,
      nonce: TEST_NONCE,
      realtimeUrl: "https://realtime.typingarena.dev",
    });

    const directives = parseDirectives(csp);
    expect(directives.get("default-src")).toEqual(["'self'"]);
    expect(directives.get("frame-ancestors")).toEqual(["'none'"]);
    expect(directives.get("img-src")).toEqual(EXPECTED_IMG_SRC);
    expect(directives.get("style-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(directives.get("script-src")).toEqual([
      "'self'",
      `'nonce-${TEST_NONCE}'`,
      "'strict-dynamic'",
    ]);
    expect(directives.get("script-src")).not.toContain("'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(directives.get("connect-src")).toEqual([
      "'self'",
      "https://in.heycatch.ai",
      "https://realtime.typingarena.dev",
      "wss://realtime.typingarena.dev",
    ]);
  });

  it("keeps connect-src to 'self' and HeyCatch ingest in production when realtimeUrl is unset", () => {
    for (const realtimeUrl of [undefined, null, "", "   "]) {
      const csp = buildContentSecurityPolicy({
        isProd: true,
        nonce: TEST_NONCE,
        realtimeUrl,
      });
      const directives = parseDirectives(csp);

      expect(directives.get("connect-src")).toEqual([
        "'self'",
        "https://in.heycatch.ai",
      ]);
      expect(directives.get("img-src")).toEqual(EXPECTED_IMG_SRC);
      expect(directives.get("script-src")).toEqual([
        "'self'",
        `'nonce-${TEST_NONCE}'`,
        "'strict-dynamic'",
      ]);
      expect(directives.get("script-src")).not.toContain("'unsafe-inline'");
      expect(csp).not.toContain("'unsafe-eval'");
    }
  });

  it("requires a valid non-empty nonce in production and rejects malformed nonces", () => {
    for (const badNonce of [
      undefined,
      null,
      "",
      "   ",
      "bad nonce",
      "abc; script-src *",
      "<script>",
      "a&b",
    ]) {
      expect(() =>
        buildContentSecurityPolicy({ isProd: true, nonce: badNonce }),
      ).toThrow();
    }

    for (const invalidDevNonce of ["", "   ", "bad; evil", "<script>"]) {
      expect(() =>
        buildContentSecurityPolicy({ isProd: false, nonce: invalidDevNonce }),
      ).toThrow();
    }
  });

  it("allows local realtime dev origins and preserves 'unsafe-eval' in non-production", () => {
    const cspWithNonce = buildContentSecurityPolicy({
      isProd: false,
      nonce: TEST_NONCE,
    });
    const directivesWithNonce = parseDirectives(cspWithNonce);

    expect(directivesWithNonce.get("connect-src")).toEqual([
      "'self'",
      "https://in.heycatch.ai",
      "http://127.0.0.1:8787",
      "ws://127.0.0.1:8787",
      "http://localhost:8787",
      "ws://localhost:8787",
    ]);
    expect(directivesWithNonce.get("img-src")).toEqual(EXPECTED_IMG_SRC);
    expect(directivesWithNonce.get("script-src")).toEqual([
      "'self'",
      `'nonce-${TEST_NONCE}'`,
      "'strict-dynamic'",
      "'unsafe-eval'",
    ]);

    const cspWithoutNonce = buildContentSecurityPolicy({
      isProd: false,
      realtimeUrl: "https://staging-rt.typingarena.dev/some/path/",
    });
    const directivesWithoutNonce = parseDirectives(cspWithoutNonce);

    expect(directivesWithoutNonce.get("script-src")).toEqual([
      "'self'",
      "'unsafe-inline'",
      "'unsafe-eval'",
    ]);
    expect(directivesWithoutNonce.get("connect-src")).toEqual([
      "'self'",
      "https://in.heycatch.ai",
      "http://127.0.0.1:8787",
      "ws://127.0.0.1:8787",
      "http://localhost:8787",
      "ws://localhost:8787",
      "https://staging-rt.typingarena.dev",
      "wss://staging-rt.typingarena.dev",
    ]);
  });

  it("deduplicates local origin in non-production when realtimeUrl matches default localhost", () => {
    const csp = buildContentSecurityPolicy({
      isProd: false,
      nonce: TEST_NONCE,
      realtimeUrl: "http://127.0.0.1:8787/",
    });
    const directives = parseDirectives(csp);

    expect(directives.get("connect-src")).toEqual([
      "'self'",
      "https://in.heycatch.ai",
      "http://127.0.0.1:8787",
      "ws://127.0.0.1:8787",
      "http://localhost:8787",
      "ws://localhost:8787",
    ]);
  });

  it("strips path/query/hash down to .origin for valid http/https URLs", () => {
    const csp = buildContentSecurityPolicy({
      isProd: true,
      nonce: TEST_NONCE,
      realtimeUrl: "http://rt.internal:9000/v1/rooms?foo=bar#frag",
    });
    const directives = parseDirectives(csp);

    expect(directives.get("connect-src")).toEqual([
      "'self'",
      "https://in.heycatch.ai",
      "http://rt.internal:9000",
      "ws://rt.internal:9000",
    ]);
  });

  it("ignores malformed or malicious realtimeUrl values and never injects directives", () => {
    const maliciousUrls = [
      "javascript:alert(1)",
      "https://ok.com; script-src *",
      "https://ok.com script-src 'unsafe-eval'",
      "ftp://bad.com",
      "ws://realtime.typingarena.dev",
      "not-a-url",
      "https://ok.com,\nscript-src *",
    ];

    for (const badUrl of maliciousUrls) {
      const csp = buildContentSecurityPolicy({
        isProd: true,
        nonce: TEST_NONCE,
        realtimeUrl: badUrl,
      });
      const directives = parseDirectives(csp);

      expect(directives.get("connect-src")).toEqual([
        "'self'",
        "https://in.heycatch.ai",
      ]);
      expect(directives.get("script-src")).toEqual([
        "'self'",
        `'nonce-${TEST_NONCE}'`,
        "'strict-dynamic'",
      ]);
      expect(csp).not.toContain("javascript:");
      expect(csp).not.toContain("ftp://");
      expect(csp).not.toContain("ok.com");
      expect(csp).not.toContain("script-src *");
      expect(csp).not.toContain("'unsafe-eval'");
    }
  });
});
