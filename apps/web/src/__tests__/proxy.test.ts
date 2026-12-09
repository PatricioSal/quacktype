// @vitest-environment node
import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../../next.config";
import { config, proxy } from "../proxy";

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

describe("proxy CSP middleware", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("mints a per-request nonce in production, overwrites spoofed request headers, and sets response CSP", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_URL", "https://realtime.typingarena.dev");

    const request = new NextRequest("https://typingarena.dev/", {
      headers: {
        "x-nonce": "spoofed-client-nonce",
        "content-security-policy": "script-src 'unsafe-inline'",
      },
    });

    const response = proxy(request);
    const responseCsp = response.headers.get("content-security-policy");
    const forwardedNonce = response.headers.get("x-middleware-request-x-nonce");
    const forwardedCsp = response.headers.get(
      "x-middleware-request-content-security-policy",
    );

    expect(responseCsp).toBeTruthy();
    expect(forwardedNonce).toBeTruthy();
    expect(forwardedNonce).not.toBe("spoofed-client-nonce");
    expect(forwardedCsp).toBe(responseCsp);

    const directives = parseDirectives(responseCsp!);
    expect(directives.get("script-src")).toEqual([
      "'self'",
      `'nonce-${forwardedNonce}'`,
      "'strict-dynamic'",
    ]);
    expect(directives.get("script-src")).not.toContain("'unsafe-inline'");
    expect(directives.get("script-src")).not.toContain("'unsafe-eval'");
    expect(directives.get("img-src")).toEqual([
      "'self'",
      "data:",
      "https://avatars.githubusercontent.com",
      "https://lh3.googleusercontent.com",
    ]);
    expect(directives.get("connect-src")).toEqual([
      "'self'",
      "https://realtime.typingarena.dev",
      "wss://realtime.typingarena.dev",
    ]);
  });

  it("generates a distinct nonce on every request", () => {
    vi.stubEnv("NODE_ENV", "production");

    const first = proxy(new NextRequest("https://typingarena.dev/"));
    const second = proxy(new NextRequest("https://typingarena.dev/"));

    const nonce1 = first.headers.get("x-middleware-request-x-nonce");
    const nonce2 = second.headers.get("x-middleware-request-x-nonce");

    expect(nonce1).toBeTruthy();
    expect(nonce2).toBeTruthy();
    expect(nonce1).not.toBe(nonce2);
  });

  it("preserves 'unsafe-eval' and local dev realtime origins in development", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_URL", "");

    const response = proxy(new NextRequest("http://127.0.0.1:3000/settings"));
    const responseCsp = response.headers.get("content-security-policy");
    const forwardedNonce = response.headers.get("x-middleware-request-x-nonce");

    expect(responseCsp).toBeTruthy();
    expect(forwardedNonce).toBeTruthy();

    const directives = parseDirectives(responseCsp!);
    expect(directives.get("script-src")).toEqual([
      "'self'",
      `'nonce-${forwardedNonce}'`,
      "'strict-dynamic'",
      "'unsafe-eval'",
    ]);
    expect(directives.get("connect-src")).toEqual([
      "'self'",
      "http://127.0.0.1:8787",
      "ws://127.0.0.1:8787",
      "http://localhost:8787",
      "ws://localhost:8787",
    ]);
  });

  it("matches HTML routes while skipping API, Next static/image assets, favicon, and prefetches", () => {
    for (const path of [
      "/",
      "/profile",
      "/settings",
      "/leaderboard",
      "/multiplayer",
      "/room/ABC234",
      "/privacy",
      "/terms",
    ]) {
      expect(
        unstable_doesMiddlewareMatch({
          config,
          nextConfig,
          url: path,
        }),
        `Expected matcher to match ${path}`,
      ).toBe(true);
    }

    for (const skippedPath of [
      "/api/leaderboard",
      "/api/auth/session",
      "/_next/static/chunks/main.js",
      "/_next/image?url=%2Favatar.png",
      "/favicon.ico",
    ]) {
      expect(
        unstable_doesMiddlewareMatch({
          config,
          nextConfig,
          url: skippedPath,
        }),
        `Expected matcher to skip ${skippedPath}`,
      ).toBe(false);
    }

    expect(
      unstable_doesMiddlewareMatch({
        config,
        nextConfig,
        url: "/privacy",
        headers: { "next-router-prefetch": "1" },
      }),
    ).toBe(false);

    expect(
      unstable_doesMiddlewareMatch({
        config,
        nextConfig,
        url: "/privacy",
        headers: { purpose: "prefetch" },
      }),
    ).toBe(false);
  });
});
