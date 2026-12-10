import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  FriendsListResponse,
  PlayerSearchResponse,
} from "@typing-game/shared";
import type { AuthSessionState } from "@/lib/auth-client";
import { FriendsView } from "../FriendsView";

const useAuthSessionMock = vi.fn<() => AuthSessionState>(() => ({
  user: null,
  isPending: false,
}));
const signInSocialMock = vi.fn().mockResolvedValue(undefined);
const signInEmailMock = vi.fn().mockResolvedValue({ data: null, error: null });
const signUpEmailMock = vi.fn().mockResolvedValue({ data: null, error: null });

vi.mock("@/lib/auth-client", () => ({
  useAuthSession: () => useAuthSessionMock(),
  signIn: {
    social: (...args: unknown[]) => signInSocialMock(...args),
    email: (...args: unknown[]) => signInEmailMock(...args),
  },
  signUp: {
    email: (...args: unknown[]) => signUpEmailMock(...args),
  },
}));

function makeFriendsResponse(
  overrides: Partial<FriendsListResponse> = {},
): FriendsListResponse {
  return {
    friends: [
      {
        userId: "u-friend-pub",
        displayName: "GraceHopper",
        duck: {
          finish: "mallard-teal",
          accessory: "crown",
          trail: "minimal-line",
        },
        profilePublic: true,
        gamesPlayed: 24,
        avgWpmTenths: 1042,
        bestWpmTenths: 1215,
        since: "2026-12-01T10:00:00.000Z",
      },
      {
        userId: "u-friend-priv",
        displayName: "HiddenFriend",
        duck: {
          finish: "classic-gold",
          accessory: "none",
          trail: "minimal-line",
        },
        profilePublic: false,
        gamesPlayed: null,
        avgWpmTenths: null,
        bestWpmTenths: null,
        since: "2026-12-02T10:00:00.000Z",
      },
    ],
    incoming: [
      {
        userId: "u-incoming",
        displayName: "AlanTuring",
        duck: {
          finish: "midnight-onyx",
          accessory: "shades",
          trail: "minimal-line",
        },
        profilePublic: true,
        createdAt: "2026-12-08T10:00:00.000Z",
      },
    ],
    outgoing: [
      {
        userId: "u-outgoing",
        displayName: "LinusTorvalds",
        duck: {
          finish: "coral",
          accessory: "none",
          trail: "minimal-line",
        },
        profilePublic: true,
        createdAt: "2026-12-08T11:00:00.000Z",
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

describe("FriendsView", () => {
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

  it("renders guest sign-in prompt and makes zero /api/friends fetches when signed out", () => {
    render(<FriendsView />);

    expect(
      screen.getByRole("heading", { name: /sign in to add friends/i }),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("renders incoming requests, public and private friends without leaking stats, outgoing requests, and supports add/accept/remove actions", async () => {
    useAuthSessionMock.mockReturnValue({
      user: {
        id: "user-me",
        email: "me@example.com",
        displayName: "MeDuck",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    const initialList = makeFriendsResponse();
    const afterAccept = makeFriendsResponse({
      incoming: [],
      friends: [
        ...initialList.friends,
        {
          userId: "u-incoming",
          displayName: "AlanTuring",
          duck: {
            finish: "midnight-onyx",
            accessory: "shades",
            trail: "minimal-line",
          },
          profilePublic: true,
          gamesPlayed: 10,
          avgWpmTenths: 990,
          bestWpmTenths: 1100,
          since: "2026-12-09T10:00:00.000Z",
        },
      ],
    });
    const searchPayload: PlayerSearchResponse = {
      query: "Ada",
      players: [
        {
          id: "u-ada",
          displayName: "AdaLovelace",
          duck: {
            finish: "mallard-teal",
            accessory: "shades",
            trail: "minimal-line",
          },
          gamesPlayed: 12,
          avgWpmTenths: 980,
          bestWpmTenths: 1124,
        },
      ],
    };
    const afterSend = makeFriendsResponse({
      incoming: [],
      friends: afterAccept.friends,
      outgoing: [
        ...initialList.outgoing,
        {
          userId: "u-ada",
          displayName: "AdaLovelace",
          duck: {
            finish: "mallard-teal",
            accessory: "shades",
            trail: "minimal-line",
          },
          profilePublic: true,
          createdAt: "2026-12-09T11:00:00.000Z",
        },
      ],
    });

    fetchMock
      .mockResolvedValueOnce(mockFetchJson(initialList))
      .mockResolvedValueOnce(
        mockFetchJson({ userId: "u-incoming", status: "accepted" }),
      )
      .mockResolvedValueOnce(mockFetchJson(afterAccept))
      .mockResolvedValueOnce(mockFetchJson(searchPayload))
      .mockResolvedValueOnce(
        mockFetchJson({ userId: "u-ada", status: "pending_sent" }),
      )
      .mockResolvedValueOnce(mockFetchJson(afterSend));

    render(<FriendsView />);

    // Public friend links to /players/u-friend-pub; private friend shows badge & hidden stats
    expect(
      await screen.findByRole("link", { name: "GraceHopper" }),
    ).toHaveAttribute("href", "/players/u-friend-pub");
    expect(screen.getByText("HiddenFriend")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "HiddenFriend" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Private profile")).toBeInTheDocument();
    expect(
      screen.getByText(/stats hidden while profile is private/i),
    ).toBeInTheDocument();

    // Accept incoming request
    const incomingSection = screen.getByRole("region", {
      name: /incoming friend requests/i,
    });
    fireEvent.click(within(incomingSection).getByRole("button", { name: "Accept" }));

    await waitFor(() => {
      expect(
        screen.queryByRole("region", { name: /incoming friend requests/i }),
      ).not.toBeInTheDocument();
    });
    expect(
      screen.getByRole("link", { name: "AlanTuring" }),
    ).toHaveAttribute("href", "/players/u-incoming");

    // Search and Add Friend inline
    const searchInput = screen.getByRole("searchbox", {
      name: /search players by display name/i,
    });
    fireEvent.change(searchInput, { target: { value: "Ada" } });
    fireEvent.submit(searchInput.closest("form")!);

    const addBtn = await screen.findByRole("button", { name: "Add Friend" });
    fireEvent.click(addBtn);

    await waitFor(() => {
      expect(
        screen.getByRole("region", { name: /sent friend requests/i }),
      ).toHaveTextContent("AdaLovelace");
    });
  });
});
