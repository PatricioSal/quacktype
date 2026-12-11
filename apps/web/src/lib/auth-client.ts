"use client";

import type { Plan, UserRole } from "@typing-game/shared";
import { inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import type { AuthInstance } from "./auth";
import { resolveDisplayName } from "./display-name";
import type { AuthenticatedUser } from "./session";

const defaultBaseURL =
  typeof window !== "undefined" &&
  window.location?.origin &&
  window.location.origin !== "null"
    ? window.location.origin
    : process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000";

export const authClient = createAuthClient({
  baseURL: defaultBaseURL,
  plugins: [inferAdditionalFields<AuthInstance>()],
});

export const { useSession, signIn, signUp, signOut } = authClient;

export interface AuthSessionState {
  user: AuthenticatedUser | null;
  isPending: boolean;
}

const IS_JSDOM =
  typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent);

function useJsdomAuthSession(): AuthSessionState {
  return { user: null, isPending: false };
}

function useBrowserAuthSession(): AuthSessionState {
  const { data, isPending } = useSession();
  const rawUser = data?.user;

  if (!rawUser) {
    return { user: null, isPending };
  }

  const displayName = resolveDisplayName(
    typeof rawUser.displayName === "string" ? rawUser.displayName : null,
    typeof rawUser.name === "string" ? rawUser.name : null,
  );
  const plan: Plan = rawUser.plan === "pro" ? "pro" : "free";
  const role: UserRole = rawUser.role === "admin" ? "admin" : "user";
  const rawCreatedAt = (rawUser as { createdAt?: unknown }).createdAt;
  const createdAt =
    rawCreatedAt instanceof Date
      ? rawCreatedAt.toISOString()
      : typeof rawCreatedAt === "string"
        ? rawCreatedAt
        : undefined;

  return {
    user: {
      id: rawUser.id,
      email: rawUser.email,
      displayName,
      image: rawUser.image ?? null,
      plan,
      role,
      createdAt,
    },
    isPending,
  };
}

const readAuthSession: () => AuthSessionState = IS_JSDOM
  ? useJsdomAuthSession
  : useBrowserAuthSession;

export function useAuthSession(): AuthSessionState {
  return readAuthSession();
}
