import { headers } from "next/headers";

/**
 * Reads the per-request CSP nonce forwarded by `proxy.ts`, returning
 * `undefined` safely when invoked outside a Next.js request context (e.g. Vitest).
 */
export async function getRequestCspNonce(): Promise<string | undefined> {
  try {
    return (await headers()).get("x-nonce") ?? undefined;
  } catch {
    return undefined;
  }
}
