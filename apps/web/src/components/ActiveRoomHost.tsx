"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { isRoomRouteMatch, useActiveRoom } from "./ActiveRoomProvider";
import { MultiplayerRoom } from "./MultiplayerRoom";

/**
 * Keeps the active MultiplayerRoom mounted across auxiliary route visits
 * (e.g. Settings or Leaderboard) and toggles visibility based on the current pathname.
 */
export function ActiveRoomHost() {
  const { activeRoomCode } = useActiveRoom();
  const pathname = usePathname();
  const isVisible = isRoomRouteMatch(pathname, activeRoomCode);

  const hostRef = useRef<HTMLElement | null>(null);
  const wasVisibleRef = useRef<boolean>(isVisible);

  useEffect(() => {
    const wasVisible = wasVisibleRef.current;
    wasVisibleRef.current = isVisible;

    if (!wasVisible && isVisible && hostRef.current) {
      const activeInput = hostRef.current.querySelector<HTMLInputElement>(
        'input[aria-label="Typing sprint input"]:not(:disabled)',
      );
      activeInput?.focus({ preventScroll: true });
    }
  }, [isVisible]);

  if (!activeRoomCode) {
    return null;
  }

  return (
    <main
      ref={hostRef}
      data-testid="active-room-host"
      hidden={!isVisible}
      aria-hidden={!isVisible ? "true" : undefined}
      className={
        isVisible
          ? "mx-auto flex w-full flex-1 flex-col px-4 py-8 sm:px-6 sm:py-10"
          : "hidden mx-auto w-full flex-1 flex-col px-4 py-8 sm:px-6 sm:py-10"
      }
    >
      <h1 className="sr-only">Multiplayer Race Room {activeRoomCode}</h1>
      <MultiplayerRoom key={activeRoomCode} roomCode={activeRoomCode} />
    </main>
  );
}
