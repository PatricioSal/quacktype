import { describe, expect, it } from "vitest";
import { buildContentSecurityPolicy } from "../csp";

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

describe("buildContentSecurityPolicy", () => {
  it("allows configured HTTPS and WSS realtime origins in production without loosening script-src or default-src", () => {
    const csp = buildContentSecurityPolicy({
      isProd: true,
      realtimeUrl: "https://realtime.typingarena.dev",
    });

    const directives = parseDirectives(csp);
    expect(directives.get("default-src")).toEqual(["'self'"]);
    expect(directives.get("frame-ancestors")).toEqual(["'none'"]);
    expect(directives.get("script-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(csp).not.toContain("'unsafe-eval'");
    expect(directives.get("connect-src")).toEqual([
      "'self'",
      "https://realtime.typingarena.dev",
      "wss://realtime.typingarena.dev",
    ]);
  });

  it("keeps connect-src strictly 'self' in production when realtimeUrl is unset", () => {
    for (const realtimeUrl of [undefined, null, "", "   "]) {
      const csp = buildContentSecurityPolicy({ isProd: true, realtimeUrl });
      const directives = parseDirectives(csp);

      expect(directives.get("connect-src")).toEqual(["'self'"]);
      expect(directives.get("script-src")).toEqual([
        "'self'",
        "'unsafe-inline'",
      ]);
      expect(csp).not.toContain("'unsafe-eval'");
    }
  });

  it("allows local realtime dev origins in non-production alongside any configured realtimeUrl", () => {
    const cspWithoutUrl = buildContentSecurityPolicy({ isProd: false });
    const directivesWithoutUrl = parseDirectives(cspWithoutUrl);

    expect(directivesWithoutUrl.get("connect-src")).toEqual([
      "'self'",
      "http://127.0.0.1:8787",
      "ws://127.0.0.1:8787",
      "http://localhost:8787",
      "ws://localhost:8787",
    ]);
    expect(directivesWithoutUrl.get("script-src")).toEqual([
      "'self'",
      "'unsafe-inline'",
      "'unsafe-eval'",
    ]);

    const cspWithUrl = buildContentSecurityPolicy({
      isProd: false,
      realtimeUrl: "https://staging-rt.typingarena.dev/some/path/",
    });
    const directivesWithUrl = parseDirectives(cspWithUrl);

    expect(directivesWithUrl.get("connect-src")).toEqual([
      "'self'",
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
      realtimeUrl: "http://127.0.0.1:8787/",
    });
    const directives = parseDirectives(csp);

    expect(directives.get("connect-src")).toEqual([
      "'self'",
      "http://127.0.0.1:8787",
      "ws://127.0.0.1:8787",
      "http://localhost:8787",
      "ws://localhost:8787",
    ]);
  });

  it("strips path/query/hash down to .origin for valid http/https URLs", () => {
    const csp = buildContentSecurityPolicy({
      isProd: true,
      realtimeUrl: "http://rt.internal:9000/v1/rooms?foo=bar#frag",
    });
    const directives = parseDirectives(csp);

    expect(directives.get("connect-src")).toEqual([
      "'self'",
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
        realtimeUrl: badUrl,
      });
      const directives = parseDirectives(csp);

      expect(directives.get("connect-src")).toEqual(["'self'"]);
      expect(directives.get("script-src")).toEqual([
        "'self'",
        "'unsafe-inline'",
      ]);
      expect(csp).not.toContain("javascript:");
      expect(csp).not.toContain("ftp://");
      expect(csp).not.toContain("ok.com");
      expect(csp).not.toContain("script-src *");
      expect(csp).not.toContain("'unsafe-eval'");
    }
  });
});
