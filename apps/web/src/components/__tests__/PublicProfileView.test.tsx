import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicPlayerProfileResponse } from "@typing-game/shared";
import type { AuthSessionState } from "@/lib/auth-client";
import { PublicProfileView } from "../PublicProfileView";

const useAuthSessionMock = vi.fn<() => AuthSessionState>(() => ({
  user: null,
  isPending: false,
}));

vi.mock("@/lib/auth-client", () => ({
  useAuthSession: () => useAuthSessionMock(),
}));

function makePublicProfile(
  overrides: Partial<PublicPlayerProfileResponse> = {},
): PublicPlayerProfileResponse {
  return {
    player: {
      id: "user-ada",
      displayName: "AdaLovelace",
      duck: {
        finish: "mallard-teal",
        accessory: "crown",
        trail: "minimal-line",
      },
      memberSince: "2026-11",
    },
    stats: {
      gamesPlayed: 18,
      multiplayerWins: 4,
      totalWordsTyped: 720,
      avgWpmTenths: 985,
    },
    personalBests: [
      {
        difficulty: "easy",
        mode: "single",
        bestWpmTenths: 1142,
        accuracyBps: 9880,
        achievedAt: "2026-12-05T14:00:00.000Z",
      },
    ],
    recentMatches: [
      {
        mode: "multiplayer",
        difficulty: "medium",
        isRanked: true,
        wpmTenths: 1035,
        grossWpmTenths: 1050,
        accuracyBps: 9790,
        durationMs: 23400,
        placement: 1,
        playerCount: 4,
        createdAt: "2026-12-06T12:00:00.000Z",
      },
    ],
    ...overrides,
  };
}

function mockFetchJson(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("PublicProfileView", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    useAuthSessionMock.mockReturnValue({ user: null, isPending: false });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    useAuthSessionMock.mockReset();
  });

  it("renders public stats, personal bests, match history, member since, and copy link without private account fields", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    fetchMock.mockResolvedValueOnce(mockFetchJson(makePublicProfile()));

    render(<PublicProfileView userId="user-ada" />);

    expect(await screen.findByText("AdaLovelace")).toBeInTheDocument();
    expect(screen.getByText(/Member since Nov 2026/i)).toBeInTheDocument();
    expect(screen.getByText("18")).toBeInTheDocument();
    expect(screen.getByText("98.5")).toBeInTheDocument();
    expect(screen.getByText("114.2 WPM")).toBeInTheDocument();
    expect(screen.getByText("103.5")).toBeInTheDocument();
    expect(screen.getByText("(#1/4)")).toBeInTheDocument();

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("/api/players/user-ada");
    expect(screen.queryByText(/@/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Admin/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /copy profile link/i }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/players\/user-ada$/),
      );
      expect(
        screen.getByRole("button", { name: /copied!/i }),
      ).toBeInTheDocument();
    });
  });

  it("shows generic anti-enumeration message on 404 for non-owners, and owner hint when signed-in user views own private profile", async () => {
    fetchMock.mockResolvedValueOnce(
      mockFetchJson({ error: "PLAYER_NOT_FOUND" }, 404),
    );

    const { rerender } = render(<PublicProfileView userId="user-hidden" />);

    expect(
      await screen.findByText(
        /this player does not exist or has chosen to keep their profile private/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /back to leaderboard/i }),
    ).toHaveAttribute("href", "/leaderboard");

    useAuthSessionMock.mockReturnValue({
      user: {
        id: "user-self",
        email: "me@example.com",
        displayName: "Me",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });
    fetchMock.mockResolvedValueOnce(
      mockFetchJson({ error: "PLAYER_NOT_FOUND" }, 404),
    );

    rerender(<PublicProfileView userId="user-self" />);

    expect(
      await screen.findByText(/your profile is currently private/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /manage in profile/i }),
    ).toHaveAttribute("href", "/profile");
  });

  it("renders rate-limit alert on 429 and retries cleanly", async () => {
    fetchMock
      .mockResolvedValueOnce(mockFetchJson({ error: "RATE_LIMITED" }, 429))
      .mockResolvedValueOnce(mockFetchJson(makePublicProfile()));

    render(<PublicProfileView userId="user-ada" />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/too many requests/i);

    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText("AdaLovelace")).toBeInTheDocument();
  });

  it("supports Add Friend, Cancel Request, Accept Friend, and Remove Friend for signed-in visitors while guests make zero /api/friends calls", async () => {
    // Guest makes zero /api/friends calls
    fetchMock.mockResolvedValueOnce(mockFetchJson(makePublicProfile()));
    const { unmount } = render(<PublicProfileView userId="user-ada" />);
    expect(await screen.findByText("AdaLovelace")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole("button", { name: /add friend/i }),
    ).not.toBeInTheDocument();
    unmount();

    // Signed-in visitor: none -> Add Friend -> pending_sent -> Cancel Request -> none
    fetchMock.mockReset();
    useAuthSessionMock.mockReturnValue({
      user: {
        id: "user-visitor",
        email: "visitor@example.com",
        displayName: "VisitorDuck",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    fetchMock
      .mockResolvedValueOnce(mockFetchJson(makePublicProfile()))
      .mockResolvedValueOnce(
        mockFetchJson({ userId: "user-ada", status: "none" }),
      )
      .mockResolvedValueOnce(
        mockFetchJson({ userId: "user-ada", status: "pending_sent" }),
      )
      .mockResolvedValueOnce(
        mockFetchJson({ userId: "user-ada", status: "none" }),
      );

    const view1 = render(<PublicProfileView userId="user-ada" />);
    const addBtn = await screen.findByRole("button", { name: /add friend/i });
    fireEvent.click(addBtn);

    expect(await screen.findByText("Request Sent")).toBeInTheDocument();
    const cancelBtn = screen.getByRole("button", { name: /cancel request/i });
    fireEvent.click(cancelBtn);

    expect(
      await screen.findByRole("button", { name: /add friend/i }),
    ).toBeInTheDocument();
    view1.unmount();

    // Signed-in visitor with pending_received: Accept Friend -> Friends -> Remove Friend
    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce(mockFetchJson(makePublicProfile()))
      .mockResolvedValueOnce(
        mockFetchJson({ userId: "user-ada", status: "pending_received" }),
      )
      .mockResolvedValueOnce(
        mockFetchJson({ userId: "user-ada", status: "accepted" }),
      )
      .mockResolvedValueOnce(
        mockFetchJson({ userId: "user-ada", status: "none" }),
      );

    render(<PublicProfileView userId="user-ada" />);
    const acceptBtn = await screen.findByRole("button", {
      name: /accept friend/i,
    });
    fireEvent.click(acceptBtn);

    expect(await screen.findByText("Friends")).toBeInTheDocument();
    const removeBtn = screen.getByRole("button", { name: /remove friend/i });
    fireEvent.click(removeBtn);

    expect(
      await screen.findByRole("button", { name: /add friend/i }),
    ).toBeInTheDocument();
  });
});
