"use client";

import { useEffect, useId, useRef, type KeyboardEvent } from "react";
import type { ActiveRoomStatus } from "./ActiveRoomProvider";

export interface LeaveRoomDialogProps {
  open: boolean;
  roomCode: string | null;
  roomStatus: ActiveRoomStatus | null;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Accessible confirmation modal shown when leaving an active multiplayer room
 * via protected navigation links or the in-room Leave room button.
 */
export function LeaveRoomDialog({
  open,
  roomCode,
  roomStatus,
  onCancel,
  onConfirm,
}: LeaveRoomDialogProps) {
  const headingId = useId();
  const descriptionId = useId();
  const stayButtonRef = useRef<HTMLButtonElement | null>(null);
  const leaveButtonRef = useRef<HTMLButtonElement | null>(null);
  const confirmedRef = useRef<boolean>(false);

  useEffect(() => {
    if (!open) {
      return;
    }

    confirmedRef.current = false;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    stayButtonRef.current?.focus();

    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (!confirmedRef.current && previousFocus && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, [open, onCancel]);

  if (!open || !roomCode) {
    return null;
  }

  const isInActiveRace =
    roomStatus === "countdown" || roomStatus === "racing";

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") {
      return;
    }
    const stayBtn = stayButtonRef.current;
    const leaveBtn = leaveButtonRef.current;
    if (!stayBtn || !leaveBtn) {
      return;
    }

    if (event.shiftKey) {
      if (document.activeElement === stayBtn) {
        event.preventDefault();
        leaveBtn.focus();
      } else if (document.activeElement !== leaveBtn) {
        event.preventDefault();
        stayBtn.focus();
      }
      return;
    }

    if (document.activeElement === leaveBtn) {
      event.preventDefault();
      stayBtn.focus();
    } else if (document.activeElement !== stayBtn) {
      event.preventDefault();
      stayBtn.focus();
    }
  };

  return (
    <div
      data-testid="leave-room-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={headingId}
        aria-describedby={descriptionId}
        onKeyDown={handleDialogKeyDown}
        className="w-full max-w-md rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xl"
      >
        <h2
          id={headingId}
          className="text-base font-semibold tracking-tight text-[var(--text)]"
        >
          Leave room {roomCode}?
        </h2>

        <div
          id={descriptionId}
          className="mt-2 space-y-1.5 text-sm text-[var(--muted)]"
        >
          <p>You&apos;ll be removed from the room.</p>
          {isInActiveRace ? (
            <p className="font-medium text-[var(--error)]">
              Your current race won&apos;t count.
            </p>
          ) : null}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
          <button
            ref={stayButtonRef}
            type="button"
            onClick={onCancel}
            className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            Stay in room
          </button>
          <button
            ref={leaveButtonRef}
            type="button"
            onClick={() => {
              confirmedRef.current = true;
              onConfirm();
            }}
            className="inline-flex items-center rounded-lg border border-[var(--error)]/50 bg-[var(--error)]/15 px-4 py-2 text-xs font-semibold text-[var(--error)] transition-colors hover:bg-[var(--error)]/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--error)]"
          >
            Leave room
          </button>
        </div>
      </div>
    </div>
  );
}
