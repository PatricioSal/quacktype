"use client";

import { signIn } from "@/lib/auth-client";

export type SocialSignInProvider = "github" | "google";

type BetterAuthSocialResult =
  | {
      data?: unknown;
      error?: { message?: string; statusText?: string } | null;
    }
  | undefined;

/**
 * Initiates Better Auth social OAuth sign-in and returns a user-friendly
 * error message if sign-in fails or resolves `{ error }`, or `null` on success.
 */
export async function startSocialSignIn(
  provider: SocialSignInProvider,
): Promise<string | null> {
  try {
    const result = (await signIn.social({
      provider,
    })) as BetterAuthSocialResult;
    if (result?.error) {
      return (
        result.error.message ||
        result.error.statusText ||
        "Sign in failed. Please check OAuth configuration."
      );
    }
    return null;
  } catch (err) {
    return err instanceof Error && err.message
      ? err.message
      : "Sign in failed. Please check your connection and try again.";
  }
}
