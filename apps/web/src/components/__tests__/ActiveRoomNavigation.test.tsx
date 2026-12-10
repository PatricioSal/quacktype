import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthSessionState } from "@/lib/auth-client";
import { ActiveRoomHost } from "../ActiveRoomHost";
import {
  ActiveRoomProvider,
  useActiveRoom,
  type ActiveRoomStatus,
} from "../ActiveRoomProvider";
import { AppNav } from "../AppNav";
import { PreferencesProvider } from "../PreferencesProvider";
import { RoomRouteActivator } from "../RoomRouteActivator";

const usePathnameMock = vi.fn<() => string | null>(() => "/");
const pushMock = vi.fn();
const useAuthSessionMock = vi.fn<() => AuthSessionState>(() => ({
  user: null,
  isPending: false,
}));

const mountCalls: string[] = [];
const unmountCalls: string[] = [];
let latestReportRoomState: ((state: {
  status: ActiveRoomStatus | null;
  countdownSeconds: number | null;
}) => void) | null = null;
let latestRequestLeave: ((href: string) => void) | null = null;
let latestLeaveRoom: (() => void) | null = null;

vi.mock("next/navigation", () => ({
  usePathname: () => usePathnameMock(),
  useRouter: () => ({
    push: pushMock,
  }),
}));

vi.mock("@/lib/auth-client", () => ({
  useAuthSession: () => useAuthSessionMock(),
  signIn: {
    social: vi.fn().mockResolvedValue(undefined),
    email: vi.fn().mockResolvedValue({ data: null, error: null }),
  },
  signUp: {
    email: vi.fn().mockResolvedValue({ data: null, error: null }),
  },
  signOut: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../MultiplayerRoom", () => ({
  MultiplayerRoom: ({ roomCode }: { roomCode: string }) => {
    const { reportRoomState, requestLeave, leaveRoom } = useActiveRoom();
    latestReportRoomState = reportRoomState;
    latestRequestLeave = requestLeave;
    latestLeaveRoom = leaveRoom;

    useEffect(() => {
      mountCalls.push(roomCode);
      return () => {
        unmountCalls.push(roomCode);
      };
    }, [roomCode]);

    return (
      <div data-testid="mock-multiplayer-room" data-room-code={roomCode}>
        Mock room {roomCode}
      </div>
    );
  },
}));

function TestShell({
  routeRoomCode,
}: {
  routeRoomCode?: string;
}) {
  return (
    <PreferencesProvider>
      <ActiveRoomProvider>
        <AppNav />
        {routeRoomCode ? <RoomRouteActivator roomCode={routeRoomCode} /> : null}
        <ActiveRoomHost />
      </ActiveRoomProvider>
    </PreferencesProvider>
  );
}

describe("ActiveRoomProvider, AppNav, LeaveRoomDialog, ActiveRoomHost & RoomRouteActivator", () => {
  beforeEach(() => {
    localStorage.clear();
    usePathnameMock.mockReset();
    usePathnameMock.mockReturnValue("/");
    pushMock.mockReset();
    useAuthSessionMock.mockReset();
    useAuthSessionMock.mockReturnValue({ user: null, isPending: false });
    mountCalls.length = 0;
    unmountCalls.length = 0;
    latestReportRoomState = null;
    latestRequestLeave = null;
    latestLeaveRoom = null;
  });

  afterEach(() => {
    cleanup();
  });

  it("renders no room tab, host, or leave dialog when no room is active", () => {
    usePathnameMock.mockReturnValue("/");
    render(<TestShell />);

    expect(screen.queryByTestId("nav-room-tab")).not.toBeInTheDocument();
    expect(screen.queryByTestId("active-room-host")).not.toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    const soloLink = screen.getByRole("link", { name: /^solo$/i });
    const clickEvent = new MouseEvent("click", { bubbles: true, cancelable: true });
    fireEvent(soloLink, clickEvent);
    expect(clickEvent.defaultPrevented).toBe(false);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("renders Room tab with status chips, keeps MultiplayerRoom mounted while hidden on auxiliary routes, and restores visibility on return", () => {
    usePathnameMock.mockReturnValue("/room/ab2c3d");
    const { rerender } = render(<TestShell routeRoomCode="AB2C3D" />);

    expect(mountCalls).toEqual(["AB2C3D"]);
    expect(unmountCalls).toEqual([]);

    const host = screen.getByTestId("active-room-host");
    expect(host).toBeVisible();
    expect(host).not.toHaveAttribute("hidden");
    expect(host).not.toHaveAttribute("aria-hidden");
    expect(host.className).toContain("flex");
    expect(host.className).not.toContain("hidden");
    expect(
      within(host).getByRole("heading", {
        level: 1,
        name: "Multiplayer Race Room AB2C3D",
      }),
    ).toBeInTheDocument();

    const roomTab = screen.getByTestId("nav-room-tab");
    expect(roomTab).toHaveAttribute("href", "/room/AB2C3D");
    expect(roomTab).toHaveAttribute("aria-current", "page");
    expect(roomTab).toHaveTextContent("Room AB2C3D");
    expect(roomTab).toHaveTextContent("Joining");
    expect(roomTab.querySelector(".motion-safe\\:animate-ping")).toBeNull();

    // Verify all status chips on Room tab
    act(() => {
      latestReportRoomState?.({ status: "waiting", countdownSeconds: null });
    });
    expect(roomTab).toHaveTextContent("Lobby");

    act(() => {
      latestReportRoomState?.({ status: "countdown", countdownSeconds: null });
    });
    expect(roomTab).toHaveTextContent("Starting 3");

    act(() => {
      latestReportRoomState?.({ status: "countdown", countdownSeconds: 2 });
    });
    expect(roomTab).toHaveTextContent("Starting 2");

    act(() => {
      latestReportRoomState?.({ status: "racing", countdownSeconds: null });
    });
    expect(roomTab).toHaveTextContent("Live");

    act(() => {
      latestReportRoomState?.({ status: "finished", countdownSeconds: null });
    });
    expect(roomTab).toHaveTextContent("Results");

    act(() => {
      latestReportRoomState?.({ status: "closed", countdownSeconds: null });
    });
    expect(roomTab).toHaveTextContent("Closed");

    act(() => {
      latestReportRoomState?.({ status: "waiting", countdownSeconds: null });
    });

    // Leaderboard, Friends, and Support navigate normally without prompting
    for (const label of [/^leaderboard$/i, /^friends$/i, /^support$/i]) {
      const link = screen.getByRole("link", { name: label });
      const navEvt = new MouseEvent("click", { bubbles: true, cancelable: true });
      fireEvent(link, navEvt);
      expect(navEvt.defaultPrevented).toBe(false);
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    }

    // Simulate route change to /settings (RoomRouteActivator unmounts)
    usePathnameMock.mockReturnValue("/settings");
    rerender(<TestShell />);

    // Host stays mounted and hidden via both hidden attr & hidden class (without flex)
    expect(mountCalls).toEqual(["AB2C3D"]);
    expect(unmountCalls).toEqual([]);
    const hiddenHost = screen.getByTestId("active-room-host");
    expect(hiddenHost).toHaveAttribute("hidden");
    expect(hiddenHost).toHaveAttribute("aria-hidden", "true");
    expect(hiddenHost.className.split(/\s+/)).toContain("hidden");
    expect(hiddenHost.className.split(/\s+/)).not.toContain("flex");
    expect(screen.getByTestId("mock-multiplayer-room")).toBeInTheDocument();

    // Room tab shows ping halo when away from /room/AB2C3D
    const tabWhileAway = screen.getByTestId("nav-room-tab");
    expect(tabWhileAway).not.toHaveAttribute("aria-current");
    expect(tabWhileAway.querySelector(".motion-safe\\:animate-ping")).not.toBeNull();

    // Return to /room/AB2C3D (remounts RoomRouteActivator without remounting MultiplayerRoom)
    usePathnameMock.mockReturnValue("/room/AB2C3D");
    rerender(<TestShell routeRoomCode="AB2C3D" />);

    expect(mountCalls).toEqual(["AB2C3D"]);
    expect(unmountCalls).toEqual([]);
    const restoredHost = screen.getByTestId("active-room-host");
    expect(restoredHost).toBeVisible();
    expect(restoredHost).not.toHaveAttribute("hidden");
    expect(restoredHost).not.toHaveAttribute("aria-hidden");
    expect(restoredHost.className).toContain("flex");
    expect(screen.getByTestId("nav-room-tab")).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("remounts MultiplayerRoom when activating a different room code", () => {
    usePathnameMock.mockReturnValue("/room/AB2C3D");
    const { rerender } = render(<TestShell routeRoomCode="AB2C3D" />);
    expect(mountCalls).toEqual(["AB2C3D"]);

    usePathnameMock.mockReturnValue("/room/XYZ789");
    rerender(<TestShell routeRoomCode="XYZ789" />);

    expect(unmountCalls).toEqual(["AB2C3D"]);
    expect(mountCalls).toEqual(["AB2C3D", "XYZ789"]);
    expect(screen.getByTestId("mock-multiplayer-room")).toHaveAttribute(
      "data-room-code",
      "XYZ789",
    );
    expect(screen.getByTestId("nav-room-tab")).toHaveAttribute(
      "href",
      "/room/XYZ789",
    );
  });

  it("prompts confirmation on Solo, Multiplayer, and QuackType logo clicks, supports Stay/Escape/backdrop cancel, and leaves on confirm", () => {
    usePathnameMock.mockReturnValue("/room/AB2C3D");
    render(<TestShell routeRoomCode="AB2C3D" />);

    act(() => {
      latestReportRoomState?.({ status: "waiting", countdownSeconds: null });
    });

    // 1. Clicking Solo opens dialog with autofocus on "Stay in room"
    const soloLink = screen.getByRole("link", { name: /^solo$/i });
    const soloClick = new MouseEvent("click", { bubbles: true, cancelable: true });
    fireEvent(soloLink, soloClick);
    expect(soloClick.defaultPrevented).toBe(true);

    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAttribute("aria-labelledby");
    expect(within(dialog).getByRole("heading")).toHaveTextContent(
      "Leave room AB2C3D?",
    );
    expect(dialog).toHaveTextContent("You'll be removed from the room.");
    expect(dialog).not.toHaveTextContent("Your current race won't count.");

    const stayButton = within(dialog).getByRole("button", {
      name: "Stay in room",
    });
    expect(stayButton).toHaveFocus();

    // Cancel via Stay in room
    fireEvent.click(stayButton);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.getByTestId("active-room-host")).toBeInTheDocument();

    // 2. Clicking QuackType logo opens dialog; Escape cancels
    const logoLink = screen.getByRole("link", { name: /quacktype/i });
    const logoClick = new MouseEvent("click", { bubbles: true, cancelable: true });
    fireEvent(logoLink, logoClick);
    expect(logoClick.defaultPrevented).toBe(true);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();

    // 3. During racing, dialog warns race won't count; backdrop click cancels
    act(() => {
      latestReportRoomState?.({ status: "racing", countdownSeconds: null });
    });
    fireEvent.click(screen.getByRole("link", { name: /^multiplayer$/i }));
    const raceDialog = screen.getByRole("alertdialog");
    expect(raceDialog).toHaveTextContent("Your current race won't count.");

    fireEvent.click(screen.getByTestId("leave-room-backdrop"));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();

    // 4. Confirming Leave room clears active room and navigates to destination
    fireEvent.click(screen.getByRole("link", { name: /^multiplayer$/i }));
    const confirmBtn = within(screen.getByRole("alertdialog")).getByRole(
      "button",
      { name: "Leave room" },
    );
    fireEvent.click(confirmBtn);

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("nav-room-tab")).not.toBeInTheDocument();
    expect(screen.queryByTestId("active-room-host")).not.toBeInTheDocument();
    expect(unmountCalls).toEqual(["AB2C3D"]);
    expect(pushMock).toHaveBeenCalledWith("/multiplayer");
  });

  it("supports direct leaveRoom() and requestLeave() from inside MultiplayerRoom", () => {
    usePathnameMock.mockReturnValue("/room/AB2C3D");
    render(<TestShell routeRoomCode="AB2C3D" />);

    act(() => {
      latestReportRoomState?.({ status: "countdown", countdownSeconds: 3 });
      latestRequestLeave?.("/multiplayer");
    });

    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("Your current race won't count.");

    act(() => {
      latestLeaveRoom?.();
    });

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("active-room-host")).not.toBeInTheDocument();
    expect(screen.queryByTestId("nav-room-tab")).not.toBeInTheDocument();
    expect(unmountCalls).toEqual(["AB2C3D"]);
  });
});
