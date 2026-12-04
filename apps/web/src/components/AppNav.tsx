"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePreferences } from "@/components/PreferencesProvider";

const NAV_ITEMS = [
  { href: "/", label: "Solo" },
  { href: "/multiplayer", label: "Multiplayer" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/settings", label: "Settings" },
] as const;

/**
 * Minimalist keyboard-friendly top navigation bar with live guest identity pill.
 */
export function AppNav() {
  const pathname = usePathname();
  const { guest, isPreviewingPro } = usePreferences();

  return (
    <header className="border-b border-[var(--border)] bg-[var(--surface)]/80 backdrop-blur-sm">
      <nav
        aria-label="Primary navigation"
        className="mx-auto flex min-h-14 max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-6"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 sm:gap-x-6">
          <Link
            href="/"
            className="flex shrink-0 items-center gap-2 rounded px-1 py-0.5 text-sm font-semibold tracking-tight text-[var(--text)] transition-colors hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 rounded-full bg-[var(--accent)]"
            />
            <span>Typing Arena</span>
          </Link>

          <ul className="flex flex-wrap items-center gap-1 sm:gap-2">
            {NAV_ITEMS.map((item) => {
              const isActive =
                item.href === "/"
                  ? pathname === "/"
                  : pathname === item.href ||
                    Boolean(pathname?.startsWith(`${item.href}/`));

              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    className={`rounded-md px-2 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] sm:px-2.5 ${
                      isActive
                        ? "bg-[var(--surface-alt)] text-[var(--accent)]"
                        : "text-[var(--muted)] hover:bg-[var(--surface-alt)]/60 hover:text-[var(--text)]"
                    }`}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {isPreviewingPro ? (
            <span className="hidden sm:inline-flex items-center rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2.5 py-0.5 text-xs font-medium text-[var(--accent)]">
              Pro Preview
            </span>
          ) : null}

          <Link
            href="/settings"
            title="Edit guest display name and preferences"
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <span className="max-w-[10rem] truncate">{guest.displayName}</span>
          </Link>
        </div>
      </nav>
    </header>
  );
}
