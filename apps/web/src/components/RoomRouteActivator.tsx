"use client";

import { useEffect } from "react";
import { useActiveRoom } from "./ActiveRoomProvider";

export interface RoomRouteActivatorProps {
  roomCode: string;
}

/**
 * Activates the persistent room host when `/room/[code]` mounts while leaving
 * the room session alive across non-room route navigations.
 */
export function RoomRouteActivator({ roomCode }: RoomRouteActivatorProps) {
  const { activateRoom } = useActiveRoom();

  useEffect(() => {
    activateRoom(roomCode);
  }, [roomCode, activateRoom]);

  return null;
}
