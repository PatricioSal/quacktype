"use client";

import { useEffect, useRef } from "react";
import { analytics } from "@heycatch/sdk";
import { usePreferences } from "@/components/PreferencesProvider";
import { useAuthSession } from "@/lib/auth-client";

interface IdentifiedSnapshot {
  id: string;
  email: string;
  name: string;
  plan: string;
}

/**
 * Keeps HeyCatch browser identity synchronized with the Better Auth session
 * and server-authoritative plan/display name state.
 */
export function HeyCatchIdentitySync() {
  const { user, isPending } = useAuthSession();
  const { guest, plan } = usePreferences();
  const lastIdentifiedRef = useRef<IdentifiedSnapshot | null>(null);

  useEffect(() => {
    if (isPending) {
      return;
    }

    if (!user) {
      if (lastIdentifiedRef.current !== null) {
        analytics.resetIdentity();
        lastIdentifiedRef.current = null;
      }
      return;
    }

    const name = guest.displayName || user.displayName;
    const email = user.email;
    const effectivePlan = plan;
    const prev = lastIdentifiedRef.current;

    if (!prev || prev.id !== user.id) {
      analytics.setIdentity(
        user.id,
        { email, name, plan: effectivePlan },
        user.createdAt ? { signup_date: user.createdAt } : undefined,
      );
      lastIdentifiedRef.current = {
        id: user.id,
        email,
        name,
        plan: effectivePlan,
      };
      return;
    }

    if (
      prev.email !== email ||
      prev.name !== name ||
      prev.plan !== effectivePlan
    ) {
      analytics.setPersonProperties({
        email,
        name,
        plan: effectivePlan,
      });
      lastIdentifiedRef.current = {
        id: user.id,
        email,
        name,
        plan: effectivePlan,
      };
    }
  }, [isPending, user, guest.displayName, plan]);

  return null;
}
