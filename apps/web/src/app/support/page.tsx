import type { Metadata } from "next";
import { hasDatabaseUrl } from "@/db";
import { isStripeConfigured } from "@/lib/billing-service";
import { PageBreadcrumbs, RelatedPages } from "@/components/RelatedPages";
import { SupportView } from "@/components/SupportView";
import { buildPageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = buildPageMetadata({
  title: "Support QuackType — Supporter Pack & Tips",
  description:
    "QuackType is 100% free to play forever. Unlock the optional $5 Supporter Pack or send a tip for badges, custom themes, and duck cosmetics.",
  path: "/support",
});

export default async function SupportPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; session_id?: string }>;
}) {
  const params = await searchParams;
  const billingEnabled = isStripeConfigured() && hasDatabaseUrl();

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-10 sm:px-6">
      <PageBreadcrumbs
        items={[{ label: "Home", href: "/" }, { label: "Support" }]}
      />

      <header className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)]">
          Support QuackType
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-[var(--muted)]">
          QuackType is 100% free to play forever with zero pay-to-win.
          Supporting helps cover live race server costs and unlocks optional
          cosmetics and layout tools.
        </p>
      </header>

      <SupportView
        billingEnabled={billingEnabled}
        initialStatus={params.status ?? null}
        initialSessionId={params.session_id ?? null}
      />

      <RelatedPages
        links={[
          {
            href: "/pricing",
            title: "Compare Guest vs Free Account",
            description:
              "See everything included for $0 alongside the optional $5 Supporter Pack.",
          },
          {
            href: "/",
            title: "Play Solo Sprints",
            description:
              "Jump straight into randomized 30-word typing runs in your browser.",
          },
          {
            href: "/multiplayer",
            title: "Live 4-Player Duck Races",
            description:
              "Race friends or public lobbies with your Supporter badge and trails.",
          },
          {
            href: "/settings",
            title: "Preview Themes & Ducks",
            description:
              "Explore all 5 free themes and Duck Locker cosmetics in Settings.",
          },
        ]}
      />
    </main>
  );
}
