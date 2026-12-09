import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeaderboardResponse } from "@typing-game/shared";
import type { AuthSessionState } from "@/lib/auth-client";
import { LeaderboardView } from "../LeaderboardView";

const useAuthSessionMock = vi.fn<() => AuthSessionState>(() => ({
  user: null,
  isPending: false,
}));
const signInSocialMock = vi.fn().mockResolvedValue(undefined);

vi.mock("@/lib/auth-client", () => ({
  useAuthSession: () => useAuthSessionMock(),
  signIn: {
    social: (...args: unknown[]) => signInSocialMock(...args),
  },
}));

function makeLeaderboardResponse(
  overrides: Partial<LeaderboardResponse> = {},
): LeaderboardResponse {
  return {
    difficulty: "easy",
    mode: "single",
    entries: [
      {
        rank: 1,
        userId: "u-1",
        displayName: "AdaLovelace",
        image: null,
        bestWpmTenths: 1124,
        accuracyBps: 9820,
        achievedAt: "2026-12-05T14:00:00.000Z",
      },
      {
        rank: 2,
        userId: "u-2",
        displayName: "GraceHopper",
        image: null,
        bestWpmTenths: 1058,
        accuracyBps: 9710,
        achievedAt: "2026-12-04T09:30:00.000Z",
      },
    ],
    totalPlayers: 2,
    currentUserRank: null,
    currentUserEntry: null,
    ...overrides,
  };
}

function mockFetchJson(payload: LeaderboardResponse, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("LeaderboardView", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    useAuthSessionMock.mockReturnValue({ user: null, isPending: false });
    signInSocialMock.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    useAuthSessionMock.mockReset();
  });

  it("fetches /api/leaderboard?difficulty=easy&mode=single on mount and renders formatted WPM, accuracy, and guest CTA", async () => {
    fetchMock.mockResolvedValueOnce(
      mockFetchJson(makeLeaderboardResponse()),
    );

    render(<LeaderboardView />);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "/api/leaderboard?difficulty=easy&mode=single",
    );

    expect(await screen.findByText("AdaLovelace")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "AdaLovelace" }),
    ).toHaveAttribute("href", "/players/u-1");
    expect(screen.getByText("112.4")).toBeInTheDocument();
    expect(screen.getByText("98.2%")).toBeInTheDocument();
    expect(screen.getByText("GraceHopper")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "GraceHopper" }),
    ).toHaveAttribute("href", "/players/u-2");
    expect(screen.getByText("105.8")).toBeInTheDocument();
    expect(screen.getByText("97.1%")).toBeInTheDocument();

    expect(
      screen.getByText(
        /sign in with github or google to post your personal best to the global leaderboard/i,
      ),
    ).toBeInTheDocument();
  });

  it("switches difficulty (Easy -> Hard) and mode (Solo -> Multiplayer) with matching query params", async () => {
    fetchMock
      .mockResolvedValueOnce(mockFetchJson(makeLeaderboardResponse()))
      .mockResolvedValueOnce(
        mockFetchJson(
          makeLeaderboardResponse({
            difficulty: "hard",
            mode: "single",
            entries: [
              {
                rank: 1,
                userId: "u-hard",
                displayName: "HardRunner",
                image: null,
                bestWpmTenths: 942,
                accuracyBps: 9650,
                achievedAt: "2026-12-05T12:00:00.000Z",
              },
            ],
            totalPlayers: 1,
          }),
        ),
      )
      .mockResolvedValueOnce(
        mockFetchJson(
          makeLeaderboardResponse({
            difficulty: "hard",
            mode: "multiplayer",
            entries: [
              {
                rank: 1,
                userId: "u-mp",
                displayName: "ArenaChamp",
                image: null,
                bestWpmTenths: 1215,
                accuracyBps: 9910,
                achievedAt: "2026-12-05T15:00:00.000Z",
              },
            ],
            totalPlayers: 1,
          }),
        ),
      );

    render(<LeaderboardView />);
    await screen.findByText("AdaLovelace");

    fireEvent.click(screen.getByRole("button", { name: /^hard$/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
      "/api/leaderboard?difficulty=hard&mode=single",
    );
    expect(await screen.findByText("HardRunner")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /^multiplayer$/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
    expect(String(fetchMock.mock.calls[2]?.[0])).toBe(
      "/api/leaderboard?difficulty=hard&mode=multiplayer",
    );
    expect(await screen.findByText("ArenaChamp")).toBeInTheDocument();
  });

  it("displays personal rank banner when currentUserRank is present and hides guest CTA when signed in", async () => {
    useAuthSessionMock.mockReturnValue({
      user: {
        id: "u-me",
        email: "me@example.com",
        displayName: "MeTypist",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    fetchMock.mockResolvedValueOnce(
      mockFetchJson(
        makeLeaderboardResponse({
          totalPlayers: 180,
          currentUserRank: 42,
          currentUserEntry: {
            rank: 42,
            userId: "u-me",
            displayName: "MeTypist",
            image: null,
            bestWpmTenths: 964,
            accuracyBps: 9780,
            achievedAt: "2026-12-05T13:00:00.000Z",
          },
        }),
      ),
    );

    render(<LeaderboardView />);

    const banner = await screen.findByTestId("current-user-rank-banner");
    expect(banner).toHaveTextContent(/your rank:\s*#42 of 180/i);
    expect(banner).toHaveTextContent(/96\.4 WPM/i);
    expect(banner).toHaveTextContent(/97\.8%/i);
    expect(
      screen.queryByText(/sign in with github or google/i),
    ).not.toBeInTheDocument();

    // Switching filters hides the stale Easy rank banner while Hard is loading
    let resolveHard: ((res: Response) => void) | undefined;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveHard = resolve;
        }),
    );

    fireEvent.click(screen.getByRole("button", { name: /^hard$/i }));
    expect(
      screen.queryByTestId("current-user-rank-banner"),
    ).not.toBeInTheDocument();

    resolveHard?.(
      mockFetchJson(
        makeLeaderboardResponse({
          difficulty: "hard",
          mode: "single",
          totalPlayers: 50,
          currentUserRank: 7,
          currentUserEntry: {
            rank: 7,
            userId: "u-me",
            displayName: "MeTypist",
            image: null,
            bestWpmTenths: 882,
            accuracyBps: 9650,
            achievedAt: "2026-12-05T13:30:00.000Z",
          },
        }),
      ),
    );

    const updatedBanner = await screen.findByTestId("current-user-rank-banner");
    expect(updatedBanner).toHaveTextContent(/your rank:\s*#7 of 50/i);
    expect(updatedBanner).toHaveTextContent(/hard · solo/i);
  });

  it("displays clean empty state with Solo Arena link when entries is empty", async () => {
    fetchMock.mockResolvedValueOnce(
      mockFetchJson(
        makeLeaderboardResponse({
          difficulty: "easy",
          mode: "single",
          entries: [],
          totalPlayers: 0,
        }),
      ),
    );

    render(<LeaderboardView />);

    expect(
      await screen.findByText(/no ranked scores yet for easy · solo/i),
    ).toBeInTheDocument();
    const playLink = screen.getByRole("link", { name: /solo arena/i });
    expect(playLink).toHaveAttribute("href", "/");
  });

  it("aborts stale requests via AbortController when switching filters rapidly and handles errors with retry", async () => {
    const signals: AbortSignal[] = [];
    let resolveSecond: ((res: Response) => void) | undefined;

    fetchMock
      .mockImplementationOnce((_url: string, init?: RequestInit) => {
        if (init?.signal) signals.push(init.signal);
        return new Promise<Response>(() => {
          // Intentionally never resolves — should be aborted when user switches filter
        });
      })
      .mockImplementationOnce((_url: string, init?: RequestInit) => {
        if (init?.signal) signals.push(init.signal);
        return new Promise<Response>((resolve) => {
          resolveSecond = resolve;
        });
      });

    render(<LeaderboardView />);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole("button", { name: /^medium$/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);

    resolveSecond?.(
      mockFetchJson(
        makeLeaderboardResponse({
          difficulty: "medium",
          entries: [
            {
              rank: 1,
              userId: "u-med",
              displayName: "LatestWinner",
              image: null,
              bestWpmTenths: 1080,
              accuracyBps: 9800,
              achievedAt: "2026-12-05T16:00:00.000Z",
            },
          ],
          totalPlayers: 1,
        }),
      ),
    );

    expect(await screen.findByText("LatestWinner")).toBeInTheDocument();

    // Error + retry flow
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "SERVER_ERROR" }), { status: 500 }),
      )
      .mockResolvedValueOnce(
        mockFetchJson(
          makeLeaderboardResponse({
            difficulty: "hard",
            entries: [
              {
                rank: 1,
                userId: "u-retried",
                displayName: "RecoveredPlayer",
                image: null,
                bestWpmTenths: 1012,
                accuracyBps: 9750,
                achievedAt: "2026-12-05T16:10:00.000Z",
              },
            ],
            totalPlayers: 1,
          }),
        ),
      );

    fireEvent.click(screen.getByRole("button", { name: /^hard$/i }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/unable to load leaderboard/i);

    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText("RecoveredPlayer")).toBeInTheDocument();
  });

  it("leaderboard sign-in shows error when signIn.social resolves {error}", async () => {
    fetchMock.mockResolvedValueOnce(
      mockFetchJson(makeLeaderboardResponse()),
    );
    signInSocialMock.mockResolvedValueOnce({
      error: { message: "OAuth provider is disabled" },
    });

    render(<LeaderboardView />);

    await screen.findByText("AdaLovelace");
    fireEvent.click(screen.getByRole("button", { name: /^github$/i }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("OAuth provider is disabled");
    expect(signInSocialMock).toHaveBeenCalledWith({ provider: "github" });
  });
});
