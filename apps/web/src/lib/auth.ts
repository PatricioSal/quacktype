import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import {
  SECURE_COOKIE_PREFIX,
  getCookies,
  stripSecureCookiePrefix,
} from "better-auth/cookies";
import { nextCookies } from "better-auth/next-js";
import { getDb, isStaticTestMode, type AppDatabase } from "../db";
import { BETTER_AUTH_SCHEMA } from "../db/schema";
import { trackServerSignupCompleted } from "./analytics-server";
import { DEFAULT_PLAYER_DISPLAY_NAME } from "./display-name";
import { createBetterAuthRateLimitStorage } from "./rate-limit";
import { TRUSTED_IP_HEADERS } from "./request-guards";

export const MIN_BETTER_AUTH_SECRET_LENGTH = 32;

export type AuthEnv = {
  NODE_ENV?: string;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_BASE_URL?: string;
  BETTER_AUTH_URL?: string;
  NEXT_PUBLIC_APP_URL?: string;
  VERCEL_URL?: string;
  VERCEL_BRANCH_URL?: string;
  VERCEL_PROJECT_PRODUCTION_URL?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
};

export interface SocialProviderCredentials {
  clientId: string;
  clientSecret: string;
}

export interface SocialProvidersConfig {
  github?: SocialProviderCredentials;
  google?: SocialProviderCredentials;
}

export const EMAIL_PASSWORD_CONFIG = {
  enabled: true,
  minPasswordLength: 8,
  maxPasswordLength: 128,
  // shortcut: requireEmailVerification is left off because no email sender is configured; enable once transactional email delivery is wired up
} as const;

export const USER_ADDITIONAL_FIELDS = {
  displayName: {
    type: "string",
    required: false,
    input: false,
  },
  plan: {
    type: "string",
    required: false,
    defaultValue: "free",
    input: false,
  },
  role: {
    type: "string",
    required: false,
    defaultValue: "user",
    input: false,
  },
} as const;

export function buildSocialProviders(env: AuthEnv): SocialProvidersConfig {
  const providers: SocialProvidersConfig = {};

  const githubClientId = env.GITHUB_CLIENT_ID?.trim();
  const githubClientSecret = env.GITHUB_CLIENT_SECRET?.trim();
  if (githubClientId && githubClientSecret) {
    providers.github = {
      clientId: githubClientId,
      clientSecret: githubClientSecret,
    };
  }

  const googleClientId = env.GOOGLE_CLIENT_ID?.trim();
  const googleClientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (googleClientId && googleClientSecret) {
    providers.google = {
      clientId: googleClientId,
      clientSecret: googleClientSecret,
    };
  }

  return providers;
}

function sanitizeDisplayNameCandidate(raw: string | null | undefined): string {
  if (!raw) return "";
  const cleaned = raw
    .replace(/[^a-zA-Z0-9 _-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 20)
    .trim();
  return cleaned.length >= 2 ? cleaned : "";
}

export function resolveInitialDisplayName(
  name?: string | null,
  _email?: string | null,
): string {
  const fromName = sanitizeDisplayNameCandidate(name);
  if (fromName) return fromName;

  return DEFAULT_PLAYER_DISPLAY_NAME;
}

export function normalizeOriginUrl(raw?: string | null): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  return withScheme.replace(/\/+$/, "");
}

export function resolveAuthBaseUrl(env: AuthEnv): string | undefined {
  return (
    normalizeOriginUrl(env.BETTER_AUTH_BASE_URL) ||
    normalizeOriginUrl(env.BETTER_AUTH_URL) ||
    normalizeOriginUrl(env.NEXT_PUBLIC_APP_URL) ||
    normalizeOriginUrl(env.VERCEL_PROJECT_PRODUCTION_URL) ||
    normalizeOriginUrl(env.VERCEL_URL)
  );
}

export function buildTrustedOrigins(env: AuthEnv): string[] {
  const candidates = [
    normalizeOriginUrl(env.BETTER_AUTH_BASE_URL),
    normalizeOriginUrl(env.BETTER_AUTH_URL),
    normalizeOriginUrl(env.NEXT_PUBLIC_APP_URL),
    normalizeOriginUrl(env.VERCEL_PROJECT_PRODUCTION_URL),
    normalizeOriginUrl(env.VERCEL_BRANCH_URL),
    normalizeOriginUrl(env.VERCEL_URL),
  ];

  const unique: string[] = [];
  for (const origin of candidates) {
    if (origin && !unique.includes(origin)) {
      unique.push(origin);
    }
  }
  return unique;
}

function readAuthEnv(source: NodeJS.ProcessEnv = process.env): AuthEnv {
  return {
    NODE_ENV: source.NODE_ENV,
    BETTER_AUTH_SECRET: source.BETTER_AUTH_SECRET,
    BETTER_AUTH_BASE_URL: source.BETTER_AUTH_BASE_URL,
    BETTER_AUTH_URL: source.BETTER_AUTH_URL,
    NEXT_PUBLIC_APP_URL: source.NEXT_PUBLIC_APP_URL,
    VERCEL_URL: source.VERCEL_URL,
    VERCEL_BRANCH_URL: source.VERCEL_BRANCH_URL,
    VERCEL_PROJECT_PRODUCTION_URL: source.VERCEL_PROJECT_PRODUCTION_URL,
    GITHUB_CLIENT_ID: source.GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET: source.GITHUB_CLIENT_SECRET,
    GOOGLE_CLIENT_ID: source.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: source.GOOGLE_CLIENT_SECRET,
  };
}

export function buildAuthBaseOptions(env: AuthEnv = readAuthEnv()) {
  const baseURL = resolveAuthBaseUrl(env);
  const trustedOrigins = buildTrustedOrigins(env);

  return {
    baseURL,
    trustedOrigins,
    emailAndPassword: EMAIL_PASSWORD_CONFIG,
    socialProviders: buildSocialProviders(env),
    user: {
      additionalFields: USER_ADDITIONAL_FIELDS,
    },
    advanced: {
      ipAddress: {
        ipAddressHeaders: [...TRUSTED_IP_HEADERS],
      },
    },
  };
}

export function createAuthInstance(
  env: AuthEnv = readAuthEnv(),
  db: AppDatabase = getDb(),
) {
  const nodeEnv = (env.NODE_ENV ?? process.env.NODE_ENV)?.trim();
  const secret = env.BETTER_AUTH_SECRET?.trim() || undefined;
  if (
    nodeEnv !== "test" &&
    (!secret || secret.length < MIN_BETTER_AUTH_SECRET_LENGTH)
  ) {
    throw new Error(
      `BETTER_AUTH_SECRET must be set and at least ${MIN_BETTER_AUTH_SECRET_LENGTH} characters long outside test environments.`,
    );
  }

  const baseOptions = buildAuthBaseOptions(env);

  return betterAuth({
    ...baseOptions,
    secret,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: BETTER_AUTH_SCHEMA,
    }),
    rateLimit: {
      enabled: true,
      customStorage: createBetterAuthRateLimitStorage(db),
      customRules: {
        "/sign-in/email": { window: 900, max: 10 },
        "/sign-up/email": { window: 900, max: 10 },
        "/change-password": { window: 900, max: 10 },
        "/change-email": { window: 900, max: 10 },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const existingDisplayName =
              typeof user.displayName === "string"
                ? user.displayName.trim()
                : "";
            return {
              data: {
                ...user,
                displayName:
                  existingDisplayName || resolveInitialDisplayName(user.name),
                plan: "free",
                role: "user",
              },
            };
          },
          after: async (user, context) => {
            const rawCreatedAt = (user as { createdAt?: unknown }).createdAt;
            const createdAt =
              rawCreatedAt instanceof Date
                ? rawCreatedAt.toISOString()
                : typeof rawCreatedAt === "string"
                  ? rawCreatedAt
                  : undefined;
            const displayName =
              typeof user.displayName === "string" && user.displayName.trim()
                ? user.displayName.trim()
                : resolveInitialDisplayName(user.name);
            const plan = user.plan === "pro" ? "pro" : "free";

            await trackServerSignupCompleted({
              userId: user.id,
              email: user.email,
              name: displayName,
              plan,
              createdAt,
              request: context?.request,
            });
          },
        },
      },
    },
    plugins: [nextCookies()],
  });
}

export type AuthInstance = ReturnType<typeof createAuthInstance>;

let cachedAuth: AuthInstance | null = null;

export function getAuth(): AuthInstance {
  if (isStaticTestMode()) {
    throw new Error(
      "Authentication database is disabled in static testing mode (VERCEL_ENV=preview or STATIC_TEST_MODE=true).",
    );
  }
  if (!cachedAuth) {
    cachedAuth = createAuthInstance(readAuthEnv());
  }
  return cachedAuth;
}

function formatSameSite(
  sameSite: string | undefined,
): "Lax" | "Strict" | "None" {
  const normalized = sameSite?.toLowerCase();
  if (normalized === "strict") return "Strict";
  if (normalized === "none") return "None";
  return "Lax";
}

function formatExpiredCookieHeader(
  name: string,
  attributes: {
    path?: string;
    domain?: string;
    httpOnly?: boolean;
    sameSite?: string;
  },
  secure: boolean,
): string {
  const parts = [
    `${name}=`,
    "Max-Age=0",
    `Path=${attributes.path || "/"}`,
  ];
  if (attributes.domain) {
    parts.push(`Domain=${attributes.domain}`);
  }
  if (attributes.httpOnly !== false) {
    parts.push("HttpOnly");
  }
  parts.push(`SameSite=${formatSameSite(attributes.sameSite)}`);
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

/**
 * Reads Better Auth's configured session cookie names/prefix and builds
 * `Set-Cookie` expiry headers for both standard and `__Secure-` variants.
 */
export function getExpiredSessionCookieHeaders(
  env: AuthEnv = readAuthEnv(),
): string[] {
  const authCookies = getCookies(
    cachedAuth?.options ?? buildAuthBaseOptions(env),
  );
  const sessionCookies = [authCookies.sessionToken, authCookies.sessionData];
  const headers: string[] = [];
  const seen = new Set<string>();

  for (const cookie of sessionCookies) {
    const baseName = stripSecureCookiePrefix(cookie.name);
    const variants: Array<{ name: string; secure: boolean }> = [
      { name: baseName, secure: false },
      { name: `${SECURE_COOKIE_PREFIX}${baseName}`, secure: true },
    ];

    for (const variant of variants) {
      if (seen.has(variant.name)) continue;
      seen.add(variant.name);
      headers.push(
        formatExpiredCookieHeader(
          variant.name,
          cookie.attributes,
          variant.secure,
        ),
      );
    }
  }

  return headers;
}
