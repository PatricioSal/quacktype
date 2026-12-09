"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { normalizeRoomCode } from "@typing-game/shared";
import { LeaveRoomDialog } from "./LeaveRoomDialog";

export type ActiveRoomStatus =
  | "connecting"
  | "waiting"
  | "countdown"
  | "racing"
  | "finished"
  | "closed";

export interface ActiveRoomContextValue {
  activeRoomCode: string | null;
  roomStatus: ActiveRoomStatus | null;
  countdownSeconds: number | null;
  activateRoom: (code: string) => void;
  reportRoomState: (state: {
    status: ActiveRoomStatus | null;
    countdownSeconds: number | null;
  }) => void;
  leaveRoom: () => void;
  requestLeave: (destinationHref: string) => void;
}

const NOOP = () => {};

const DEFAULT_ACTIVE_ROOM_CONTEXT: ActiveRoomContextValue = {
  activeRoomCode: null,
  roomStatus: null,
  countdownSeconds: null,
  activateRoom: NOOP,
  reportRoomState: NOOP,
  leaveRoom: NOOP,
  requestLeave: NOOP,
};

const ActiveRoomContext = createContext<ActiveRoomContextValue | null>(null);

const ROOM_ROUTE_RE = /^\/room\/([^/]+)\/?$/;

/**
 * Checks whether a pathname targets the currently active multiplayer room route
 * using normalized room codes.
 */
export function isRoomRouteMatch(
  pathname: string | null,
  activeRoomCode: string | null,
): boolean {
  if (!pathname || !activeRoomCode) {
    return false;
  }
  const match = ROOM_ROUTE_RE.exec(pathname);
  if (!match) {
    return false;
  }
  const rawSegment = match[1]!;
  let decoded = rawSegment;
  try {
    decoded = decodeURIComponent(rawSegment);
  } catch {
    // Keep raw segment if URI decoding fails.
  }
  return normalizeRoomCode(decoded) === normalizeRoomCode(activeRoomCode);
}

/**
 * Tracks the persistent multiplayer room session across route navigations
 * and coordinates the LeaveRoomDialog confirmation flow.
 */
export function ActiveRoomProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [roomStatus, setRoomStatus] = useState<ActiveRoomStatus | null>(null);
  const [countdownSeconds, setCountdownSeconds] = useState<number | null>(null);
  const [pendingDestination, setPendingDestination] = useState<string | null>(
    null,
  );

  const activeRoomCodeRef = useRef<string | null>(activeRoomCode);
  activeRoomCodeRef.current = activeRoomCode;

  const activateRoom = useCallback((code: string) => {
    const normalized = normalizeRoomCode(code);
    if (!normalized) {
      return;
    }
    if (activeRoomCodeRef.current === normalized) {
      return;
    }
    activeRoomCodeRef.current = normalized;
    setActiveRoomCode(normalized);
    setRoomStatus("connecting");
    setCountdownSeconds(null);
    setPendingDestination(null);
  }, []);

  const reportRoomState = useCallback(
    ({
      status,
      countdownSeconds: nextCountdown,
    }: {
      status: ActiveRoomStatus | null;
      countdownSeconds: number | null;
    }) => {
      setRoomStatus((prev) => (prev === status ? prev : status));
      setCountdownSeconds((prev) =>
        prev === nextCountdown ? prev : nextCountdown,
      );
    },
    [],
  );

  const leaveRoom = useCallback(() => {
    activeRoomCodeRef.current = null;
    setActiveRoomCode(null);
    setRoomStatus(null);
    setCountdownSeconds(null);
    setPendingDestination(null);
  }, []);

  const requestLeave = useCallback(
    (destinationHref: string) => {
      if (!activeRoomCodeRef.current) {
        router.push(destinationHref);
        return;
      }
      setPendingDestination(destinationHref);
    },
    [router],
  );

  const handleCancelLeave = useCallback(() => {
    setPendingDestination(null);
  }, []);

  const handleConfirmLeave = useCallback(() => {
    if (!pendingDestination) {
      return;
    }
    const destination = pendingDestination;
    leaveRoom();
    router.push(destination);
  }, [leaveRoom, pendingDestination, router]);

  const value = useMemo<ActiveRoomContextValue>(
    () => ({
      activeRoomCode,
      roomStatus,
      countdownSeconds,
      activateRoom,
      reportRoomState,
      leaveRoom,
      requestLeave,
    }),
    [
      activeRoomCode,
      roomStatus,
      countdownSeconds,
      activateRoom,
      reportRoomState,
      leaveRoom,
      requestLeave,
    ],
  );

  return (
    <ActiveRoomContext.Provider value={value}>
      {children}
      <LeaveRoomDialog
        open={pendingDestination !== null && activeRoomCode !== null}
        roomCode={activeRoomCode}
        roomStatus={roomStatus}
        onCancel={handleCancelLeave}
        onConfirm={handleConfirmLeave}
      />
    </ActiveRoomContext.Provider>
  );
}

/**
 * Returns the persistent multiplayer room context, or a safe no-op default
 * when rendered standalone outside ActiveRoomProvider.
 */
export function useActiveRoom(): ActiveRoomContextValue {
  return useContext(ActiveRoomContext) ?? DEFAULT_ACTIVE_ROOM_CONTEXT;
}
