import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { getDb, isStaticTestMode, type AppDatabase } from "../db";
import { BETTER_AUTH_SCHEMA } from "../db/schema";

export type AuthEnv = {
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
  email?: string | null,
): string {
  const fromName = sanitizeDisplayNameCandidate(name);
  if (fromName) return fromName;

  const emailLocalPart = email?.split("@")[0];
  const fromEmail = sanitizeDisplayNameCandidate(emailLocalPart);
  if (fromEmail) return fromEmail;

  return "Player";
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

export function createAuthInstance(
  env: AuthEnv = readAuthEnv(),
  db: AppDatabase = getDb(),
) {
  const secret = env.BETTER_AUTH_SECRET?.trim() || undefined;
  const baseURL = resolveAuthBaseUrl(env);
  const trustedOrigins = buildTrustedOrigins(env);

  return betterAuth({
    secret,
    baseURL,
    trustedOrigins,
    emailAndPassword: EMAIL_PASSWORD_CONFIG,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: BETTER_AUTH_SCHEMA,
    }),
    socialProviders: buildSocialProviders(env),
    user: {
      additionalFields: USER_ADDITIONAL_FIELDS,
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
                  existingDisplayName ||
                  resolveInitialDisplayName(user.name, user.email),
                plan: "free",
                role: "user",
              },
            };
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
