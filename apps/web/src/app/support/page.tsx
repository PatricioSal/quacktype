import type { Metadata } from "next";
import { hasDatabaseUrl } from "@/db";
import { isStripeConfigured } from "@/lib/billing-service";
import { SupportView } from "@/components/SupportView";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Support QuackType — Supporter Pack & Tips",
  description:
    "QuackType is 100% free to play forever. Unlock the optional Supporter Pack or send a voluntary tip for badges, custom themes, duck cosmetics, and sound packs.",
};

export default async function SupportPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; session_id?: string }>;
}) {
  const params = await searchParams;
  const billingEnabled = isStripeConfigured() && hasDatabaseUrl();

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-10 sm:px-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)]">
          Support QuackType
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-[var(--muted)]">
          QuackType is 100% free to play — forever, with zero pay-to-win.
          Supporting helps keep multiplayer servers running and unlocks fun
          cosmetic &amp; personalization extras.
        </p>
      </header>

      <SupportView
        billingEnabled={billingEnabled}
        initialStatus={params.status ?? null}
        initialSessionId={params.session_id ?? null}
      />
    </main>
  );
}
