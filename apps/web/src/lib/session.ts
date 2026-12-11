import type { Plan, UserRole } from "@typing-game/shared";
import { headers } from "next/headers";
import { hasDatabaseUrl } from "../db";
import { getAuth } from "./auth";
import { resolveDisplayName } from "./display-name";

export type AuthenticatedUser = {
  id: string;
  email: string;
  displayName: string;
  image: string | null;
  plan: Plan;
  role: UserRole;
  createdAt?: string;
};

export async function getServerSession(
  reqHeaders?: Headers,
): Promise<AuthenticatedUser | null> {
  if (!hasDatabaseUrl()) {
    return null;
  }

  const resolvedHeaders = reqHeaders ?? (await headers());
  const sessionResult = await getAuth().api.getSession({
    headers: resolvedHeaders,
  });

  if (!sessionResult?.user) {
    return null;
  }

  const { user } = sessionResult;
  const displayName = resolveDisplayName(
    typeof user.displayName === "string" ? user.displayName : null,
    typeof user.name === "string" ? user.name : null,
  );
  const plan: Plan = user.plan === "pro" ? "pro" : "free";
  const role: UserRole = user.role === "admin" ? "admin" : "user";
  const rawCreatedAt = (user as { createdAt?: unknown }).createdAt;
  const createdAt =
    rawCreatedAt instanceof Date
      ? rawCreatedAt.toISOString()
      : typeof rawCreatedAt === "string"
        ? rawCreatedAt
        : undefined;

  return {
    id: user.id,
    email: user.email,
    displayName,
    image: user.image ?? null,
    plan,
    role,
    createdAt,
  };
}
