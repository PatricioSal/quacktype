"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { MouseEvent } from "react";
import {
  isRoomRouteMatch,
  useActiveRoom,
  type ActiveRoomStatus,
} from "@/components/ActiveRoomProvider";
import { AuthMenu } from "@/components/AuthMenu";
import { QuackTypeLogo } from "@/components/QuackTypeLogo";

const NAV_ITEMS = [
  { href: "/", label: "Solo" },
  { href: "/multiplayer", label: "Multiplayer" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/friends", label: "Friends" },
  { href: "/profile", label: "Profile" },
  { href: "/settings", label: "Settings" },
  { href: "/support", label: "Support" },
] as const;

const PROTECTED_HREFS = new Set<string>(["/", "/multiplayer"]);

function getRoomStatusChipLabel(
  status: ActiveRoomStatus | null,
  countdownSeconds: number | null,
): string {
  switch (status) {
    case "waiting":
      return "Lobby";
    case "countdown":
      return `Starting ${countdownSeconds ?? 3}`;
    case "racing":
      return "Live";
    case "finished":
      return "Results";
    case "closed":
      return "Closed";
    case "connecting":
    case null:
      return "Joining";
  }
}

/**
 * Minimalist keyboard-friendly top navigation bar with live identity, auth controls,
 * and persistent multiplayer room session tab.
 */
export function AppNav() {
  const pathname = usePathname();
  const { activeRoomCode, roomStatus, countdownSeconds, requestLeave } =
    useActiveRoom();
  const isRoomActive = isRoomRouteMatch(pathname, activeRoomCode);

  const handleProtectedClick = (
    event: MouseEvent<HTMLAnchorElement>,
    href: string,
  ) => {
    if (!activeRoomCode || !PROTECTED_HREFS.has(href)) {
      return;
    }
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    event.preventDefault();
    requestLeave(href);
  };

  return (
    <header className="relative z-40 border-b border-[var(--border)] bg-[var(--surface)]/85 backdrop-blur-sm">
      <nav
        aria-label="Primary navigation"
        className="mx-auto flex min-h-14 max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-6"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 sm:gap-x-7">
          <Link
            href="/"
            onClick={(event) => handleProtectedClick(event, "/")}
            className="flex shrink-0 items-center rounded-md px-1 py-0.5 text-[var(--text)] transition-colors hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <QuackTypeLogo size="md" />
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
                    onClick={(event) => handleProtectedClick(event, item.href)}
                    className={`relative rounded-md px-2.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      isActive
                        ? "text-[var(--accent)]"
                        : "text-[var(--muted)] hover:bg-[var(--surface-alt)]/50 hover:text-[var(--text)]"
                    }`}
                  >
                    {item.label}
                    {isActive ? (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-2 -bottom-[9px] h-[2px] rounded-full bg-[var(--accent)]"
                      />
                    ) : null}
                  </Link>
                </li>
              );
            })}

            {activeRoomCode ? (
              <li>
                <Link
                  href={`/room/${activeRoomCode}`}
                  data-testid="nav-room-tab"
                  aria-current={isRoomActive ? "page" : undefined}
                  className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                    isRoomActive
                      ? "border-[var(--accent)]/60 bg-[var(--accent)]/15 text-[var(--accent)]"
                      : "border-[var(--accent)]/40 bg-[var(--accent)]/10 text-[var(--text)] hover:border-[var(--accent)]/70 hover:bg-[var(--accent)]/15"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="relative flex h-2 w-2 shrink-0"
                  >
                    {!isRoomActive ? (
                      <span className="absolute inline-flex h-full w-full rounded-full bg-[var(--accent)] opacity-75 motion-safe:animate-ping" />
                    ) : null}
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--accent)]" />
                  </span>
                  <span className="font-mono text-xs font-semibold tracking-wider">
                    Room {activeRoomCode}
                  </span>
                  <span className="rounded-full border border-[var(--accent)]/35 bg-[var(--surface)]/80 px-1.5 py-0.5 text-[11px] font-medium leading-none text-[var(--accent)]">
                    {getRoomStatusChipLabel(roomStatus, countdownSeconds)}
                  </span>
                </Link>
              </li>
            ) : null}
          </ul>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <AuthMenu />
        </div>
      </nav>
    </header>
  );
}
