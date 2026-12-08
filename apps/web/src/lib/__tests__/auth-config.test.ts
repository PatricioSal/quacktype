import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  EMAIL_PASSWORD_CONFIG,
  USER_ADDITIONAL_FIELDS,
  buildSocialProviders,
  buildTrustedOrigins,
  normalizeOriginUrl,
  resolveAuthBaseUrl,
  resolveInitialDisplayName,
} from "../auth";
import { getServerSession } from "../session";
import { GET, POST } from "../../app/api/auth/[...all]/route";

describe("Better Auth configuration & graceful unconfigured fallback", () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;

  beforeEach(() => {
    delete process.env.DATABASE_URL;
  });

  afterEach(() => {
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
  });

  it("returns an empty socialProviders object without throwing when env is empty", () => {
    expect(buildSocialProviders({})).toEqual({});
  });

  it("enables only github when only GitHub credentials are configured", () => {
    const providers = buildSocialProviders({
      GITHUB_CLIENT_ID: "gh-id",
      GITHUB_CLIENT_SECRET: "gh-secret",
    });

    expect(providers).toEqual({
      github: {
        clientId: "gh-id",
        clientSecret: "gh-secret",
      },
    });
    expect("google" in providers).toBe(false);
  });

  it("enables only google when only Google credentials are configured", () => {
    const providers = buildSocialProviders({
      GOOGLE_CLIENT_ID: "google-id",
      GOOGLE_CLIENT_SECRET: "google-secret",
    });

    expect(providers).toEqual({
      google: {
        clientId: "google-id",
        clientSecret: "google-secret",
      },
    });
    expect("github" in providers).toBe(false);
  });

  it("enables both github and google when both sets of credentials are provided", () => {
    const providers = buildSocialProviders({
      GITHUB_CLIENT_ID: "  gh-id  ",
      GITHUB_CLIENT_SECRET: " gh-secret ",
      GOOGLE_CLIENT_ID: "google-id",
      GOOGLE_CLIENT_SECRET: "google-secret",
    });

    expect(providers).toEqual({
      github: {
        clientId: "gh-id",
        clientSecret: "gh-secret",
      },
      google: {
        clientId: "google-id",
        clientSecret: "google-secret",
      },
    });
  });

  it("ignores partial or whitespace-only provider credentials", () => {
    expect(
      buildSocialProviders({
        GITHUB_CLIENT_ID: "gh-id-only",
        GOOGLE_CLIENT_ID: "google-id",
        GOOGLE_CLIENT_SECRET: "   ",
      }),
    ).toEqual({});

    expect(
      buildSocialProviders({
        GITHUB_CLIENT_SECRET: "gh-secret-only",
        GOOGLE_CLIENT_ID: "",
        GOOGLE_CLIENT_SECRET: "google-secret",
      }),
    ).toEqual({});
  });

  it("enables emailAndPassword authentication with 8-128 char password bounds", () => {
    expect(EMAIL_PASSWORD_CONFIG).toEqual({
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    });
  });

  it("configures plan, role, and displayName additionalFields with input: false", () => {
    expect(USER_ADDITIONAL_FIELDS.plan).toMatchObject({
      type: "string",
      defaultValue: "free",
      input: false,
    });
    expect(USER_ADDITIONAL_FIELDS.role).toMatchObject({
      type: "string",
      defaultValue: "user",
      input: false,
    });
    expect(USER_ADDITIONAL_FIELDS.displayName).toMatchObject({
      type: "string",
      input: false,
    });
  });

  it("derives safe initial display names from OAuth name or falls back to Player (never email)", () => {
    expect(resolveInitialDisplayName("Ada Lovelace", "ada@example.com")).toBe(
      "Ada Lovelace",
    );
    expect(resolveInitialDisplayName("", "swift_typer@example.com")).toBe(
      "Player",
    );
    expect(resolveInitialDisplayName("!!!", "private.user@example.com")).toBe(
      "Player",
    );
    expect(resolveInitialDisplayName("日本語", "secret.name@example.com")).toBe(
      "Player",
    );
    expect(
      resolveInitialDisplayName(
        "VeryLongOAuthDisplayNameThatExceedsTwentyChars",
        "long@example.com",
      ).length,
    ).toBeLessThanOrEqual(20);
  });

  it("getServerSession returns null cleanly when DATABASE_URL is unset", async () => {
    await expect(getServerSession()).resolves.toBeNull();
    await expect(getServerSession(new Headers())).resolves.toBeNull();
  });

  it("auth route handler returns 503 AUTH_NOT_CONFIGURED when DATABASE_URL is unset", async () => {
    const getRes = await GET(
      new Request("http://localhost:3000/api/auth/get-session"),
    );
    expect(getRes.status).toBe(503);
    await expect(getRes.json()).resolves.toEqual({
      error: "AUTH_NOT_CONFIGURED",
    });

    const postRes = await POST(
      new Request("http://localhost:3000/api/auth/sign-out", {
        method: "POST",
      }),
    );
    expect(postRes.status).toBe(503);
    await expect(postRes.json()).resolves.toEqual({
      error: "AUTH_NOT_CONFIGURED",
    });
  });

  it("getServerSession returns null and auth handler returns 503 when VERCEL_ENV=preview even if DATABASE_URL is set", async () => {
    const originalVercelEnv = process.env.VERCEL_ENV;
    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/test";
    process.env.VERCEL_ENV = "preview";
    try {
      await expect(getServerSession(new Headers())).resolves.toBeNull();
      const getRes = await GET(
        new Request("http://localhost:3000/api/auth/get-session"),
      );
      expect(getRes.status).toBe(503);
      await expect(getRes.json()).resolves.toEqual({
        error: "AUTH_NOT_CONFIGURED",
      });
    } finally {
      if (originalVercelEnv === undefined) {
        delete process.env.VERCEL_ENV;
      } else {
        process.env.VERCEL_ENV = originalVercelEnv;
      }
    }
  });

  it("normalizes trailing slashes and resolves Vercel production/preview origins into baseURL and trustedOrigins", () => {
    expect(normalizeOriginUrl("https://typing-game.vercel.app///")).toBe(
      "https://typing-game.vercel.app",
    );
    expect(normalizeOriginUrl("typing-game-abc.vercel.app")).toBe(
      "https://typing-game-abc.vercel.app",
    );
    expect(
      resolveAuthBaseUrl({
        BETTER_AUTH_BASE_URL: "https://typing-game.vercel.app/",
        VERCEL_URL: "typing-game-preview.vercel.app",
      }),
    ).toBe("https://typing-game.vercel.app");
    expect(
      resolveAuthBaseUrl({
        VERCEL_PROJECT_PRODUCTION_URL: "typing-game.vercel.app",
        VERCEL_URL: "typing-game-preview.vercel.app",
      }),
    ).toBe("https://typing-game.vercel.app");

    expect(
      buildTrustedOrigins({
        BETTER_AUTH_BASE_URL: "https://typing-game.vercel.app/",
        VERCEL_PROJECT_PRODUCTION_URL: "typing-game.vercel.app",
        VERCEL_BRANCH_URL: "typing-game-git-main.vercel.app",
        VERCEL_URL: "typing-game-abc123.vercel.app",
      }),
    ).toEqual([
      "https://typing-game.vercel.app",
      "https://typing-game-git-main.vercel.app",
      "https://typing-game-abc123.vercel.app",
    ]);
  });
});
