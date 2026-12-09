import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProfileResponse } from "@typing-game/shared";
import type { AuthSessionState } from "@/lib/auth-client";
import { ProfileView } from "../ProfileView";

const useAuthSessionMock = vi.fn<() => AuthSessionState>(() => ({
  user: null,
  isPending: false,
}));
const signInSocialMock = vi.fn().mockResolvedValue(undefined);
const signInEmailMock = vi.fn().mockResolvedValue({ data: null, error: null });
const signUpEmailMock = vi.fn().mockResolvedValue({ data: null, error: null });
const signOutMock = vi.fn().mockResolvedValue(undefined);

vi.mock("@/lib/auth-client", () => ({
  useAuthSession: () => useAuthSessionMock(),
  signIn: {
    social: (...args: unknown[]) => signInSocialMock(...args),
    email: (...args: unknown[]) => signInEmailMock(...args),
  },
  signUp: {
    email: (...args: unknown[]) => signUpEmailMock(...args),
  },
  signOut: (...args: unknown[]) => signOutMock(...args),
}));

function makeProfileResponse(
  overrides: Partial<ProfileResponse> = {},
): ProfileResponse {
  return {
    user: {
      id: "user-1",
      email: "ada@example.com",
      displayName: "AdaLovelace",
      image: null,
      plan: "pro",
      role: "user",
    },
    stats: {
      gamesPlayed: 42,
      multiplayerWins: 7,
      totalWordsTyped: 1680,
      avgWpmTenths: 946,
    },
    personalBests: [
      {
        difficulty: "easy",
        mode: "single",
        bestWpmTenths: 1124,
        accuracyBps: 9850,
        achievedAt: "2026-12-05T14:00:00.000Z",
      },
      {
        difficulty: "easy",
        mode: "multiplayer",
        bestWpmTenths: 1082,
        accuracyBps: 9740,
        achievedAt: "2026-12-04T12:00:00.000Z",
      },
      {
        difficulty: "medium",
        mode: "single",
        bestWpmTenths: 985,
        accuracyBps: 9680,
        achievedAt: "2026-12-03T11:00:00.000Z",
      },
    ],
    recentMatches: [
      {
        id: "m-1",
        mode: "single",
        roomType: "solo",
        difficulty: "easy",
        isRanked: true,
        wpmTenths: 1124,
        grossWpmTenths: 1140,
        accuracyBps: 9850,
        durationMs: 18400,
        placement: null,
        playerCount: 1,
        flagged: false,
        createdAt: "2026-12-05T14:00:00.000Z",
      },
      {
        id: "m-2",
        mode: "multiplayer",
        roomType: "private",
        difficulty: "medium",
        isRanked: false,
        wpmTenths: 912,
        grossWpmTenths: 950,
        accuracyBps: 8320,
        durationMs: 24500,
        placement: 2,
        playerCount: 3,
        flagged: false,
        createdAt: "2026-12-04T16:30:00.000Z",
      },
      {
        id: "m-3",
        mode: "single",
        roomType: "solo",
        difficulty: "hard",
        isRanked: false,
        wpmTenths: 2150,
        grossWpmTenths: 2200,
        accuracyBps: 9900,
        durationMs: 4200,
        placement: null,
        playerCount: 1,
        flagged: true,
        createdAt: "2026-12-03T09:15:00.000Z",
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

describe("ProfileView", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    useAuthSessionMock.mockReturnValue({ user: null, isPending: false });
    signInSocialMock.mockClear();
    signOutMock.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    useAuthSessionMock.mockReset();
  });

  it("renders guest sign-in prompt with GitHub/Google buttons and link to / while making ZERO /api/profile fetch calls", () => {
    render(<ProfileView />);

    expect(fetchMock).not.toHaveBeenCalled();

    expect(
      screen.getByRole("heading", {
        name: /sign in to join the global leaderboard/i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/climb the global rankings/i),
    ).toBeInTheDocument();

    const githubBtn = screen.getByRole("button", {
      name: /continue with github/i,
    });
    const googleBtn = screen.getByRole("button", {
      name: /continue with google/i,
    });

    fireEvent.click(githubBtn);
    expect(signInSocialMock).toHaveBeenCalledWith({ provider: "github" });

    fireEvent.click(googleBtn);
    expect(signInSocialMock).toHaveBeenCalledWith({ provider: "google" });

    const arenaLink = screen.getByRole("link", { name: /solo arena/i });
    expect(arenaLink).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: /^terms$/i })).toHaveAttribute(
      "href",
      "/terms",
    );
    expect(
      screen.getByRole("link", { name: /^privacy policy$/i }),
    ).toHaveAttribute("href", "/privacy");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches /api/profile when signed in and renders profile header, lifetime stats, 3 difficulty PB cards, and match rows with Ranked/Unranked/Flagged badges", async () => {
    useAuthSessionMock.mockReturnValue({
      user: {
        id: "user-1",
        email: "ada@example.com",
        displayName: "AdaLovelace",
        image: null,
        plan: "pro",
        role: "user",
      },
      isPending: false,
    });

    fetchMock.mockResolvedValueOnce(mockFetchJson(makeProfileResponse()));

    render(<ProfileView />);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("/api/profile");
    expect(fetchMock.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    // Profile header
    expect(await screen.findByText("AdaLovelace")).toBeInTheDocument();
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
    expect(screen.getByText(/^Pro$/i)).toBeInTheDocument();
    expect(screen.queryByText(/^Admin$/i)).not.toBeInTheDocument();
    const settingsLink = screen.getByRole("link", { name: /settings/i });
    expect(settingsLink).toHaveAttribute("href", "/settings");

    // Lifetime stats (4 cards)
    const statsRegion = screen.getByRole("region", {
      name: /lifetime stats/i,
    });
    expect(within(statsRegion).getByText(/games played/i)).toBeInTheDocument();
    expect(within(statsRegion).getByText("42")).toBeInTheDocument();
    expect(within(statsRegion).getByText(/average wpm/i)).toBeInTheDocument();
    expect(within(statsRegion).getByText("94.6")).toBeInTheDocument();
    expect(within(statsRegion).getByText(/words typed/i)).toBeInTheDocument();
    expect(within(statsRegion).getByText("1,680")).toBeInTheDocument();
    expect(
      within(statsRegion).getByText(/multiplayer wins/i),
    ).toBeInTheDocument();
    expect(within(statsRegion).getByText("7")).toBeInTheDocument();

    // Personal Bests across Easy / Medium / Hard
    const easyCard = screen.getByTestId("pb-card-easy");
    expect(within(easyCard).getByText(/112\.4/)).toBeInTheDocument();
    expect(within(easyCard).getByText(/98\.5%/)).toBeInTheDocument();
    expect(within(easyCard).getByText(/108\.2/)).toBeInTheDocument();
    expect(within(easyCard).getByText(/97\.4%/)).toBeInTheDocument();

    const mediumCard = screen.getByTestId("pb-card-medium");
    expect(within(mediumCard).getByText(/98\.5/)).toBeInTheDocument();
    expect(within(mediumCard).getByText(/96\.8%/)).toBeInTheDocument();
    expect(within(mediumCard).getByText("—")).toBeInTheDocument();

    const hardCard = screen.getByTestId("pb-card-hard");
    expect(within(hardCard).getAllByText("—")).toHaveLength(2);

    // Recent Matches table
    const table = screen.getByRole("table", { name: /recent matches/i });
    const rows = within(table).getAllByRole("row");
    // 1 header row + 3 match rows
    expect(rows).toHaveLength(4);

    expect(within(rows[1]!).getByText("Easy")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("Solo")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("112.4")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("98.5%")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("18.4s")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("Ranked")).toBeInTheDocument();

    expect(within(rows[2]!).getByText("Medium")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("Multiplayer")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("91.2")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("83.2%")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("24.5s")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("Unranked")).toBeInTheDocument();

    expect(within(rows[3]!).getByText("Hard")).toBeInTheDocument();
    expect(within(rows[3]!).getByText("Solo")).toBeInTheDocument();
    expect(within(rows[3]!).getByText("215.0")).toBeInTheDocument();
    expect(within(rows[3]!).getByText("99.0%")).toBeInTheDocument();
    expect(within(rows[3]!).getByText("4.2s")).toBeInTheDocument();
    expect(within(rows[3]!).getByText("Flagged")).toBeInTheDocument();
  });

  it("renders clean empty-history state with link to / when recentMatches is empty", async () => {
    useAuthSessionMock.mockReturnValue({
      user: {
        id: "user-2",
        email: "newbie@example.com",
        displayName: "NewPlayer",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    fetchMock.mockResolvedValueOnce(
      mockFetchJson(
        makeProfileResponse({
          user: {
            id: "user-2",
            email: "newbie@example.com",
            displayName: "NewPlayer",
            image: null,
            plan: "free",
            role: "admin",
          },
          stats: {
            gamesPlayed: 0,
            multiplayerWins: 0,
            totalWordsTyped: 0,
            avgWpmTenths: 0,
          },
          personalBests: [],
          recentMatches: [],
        }),
      ),
    );

    render(<ProfileView />);

    expect(
      await screen.findByText(
        /no completed matches yet — run a sprint to start your history!/i,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/^Admin$/i)).toBeInTheDocument();
    expect(screen.getByText(/^Free$/i)).toBeInTheDocument();

    const startLink = screen.getByRole("link", { name: /go to solo arena/i });
    expect(startLink).toHaveAttribute("href", "/");
  });

  it("handles fetch failure with error alert + retry and aborts in-flight fetch on unmount", async () => {
    useAuthSessionMock.mockReturnValue({
      user: {
        id: "user-1",
        email: "ada@example.com",
        displayName: "AdaLovelace",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    let capturedSignal: AbortSignal | undefined;
    fetchMock.mockImplementationOnce((_url: string, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>(() => {
        // Never resolves to verify abort on unmount
      });
    });

    const { unmount } = render(<ProfileView />);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    expect(capturedSignal?.aborted).toBe(false);
    unmount();
    expect(capturedSignal?.aborted).toBe(true);

    // Now test error + retry
    fetchMock
      .mockResolvedValueOnce(
        mockFetchJson({ error: "SERVER_ERROR" }, 500),
      )
      .mockResolvedValueOnce(mockFetchJson(makeProfileResponse()));

    render(<ProfileView />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/unable to load profile/i);

    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText("AdaLovelace")).toBeInTheDocument();
  });

  it("supports self-service account deletion after typing DELETE and signs out cleanly", async () => {
    useAuthSessionMock.mockReturnValue({
      user: {
        id: "user-1",
        email: "ada@example.com",
        displayName: "AdaLovelace",
        image: null,
        plan: "pro",
        role: "user",
      },
      isPending: false,
    });

    fetchMock
      .mockResolvedValueOnce(mockFetchJson(makeProfileResponse()))
      .mockResolvedValueOnce(mockFetchJson({ deleted: true }, 200));

    signOutMock.mockImplementationOnce(async () => {
      useAuthSessionMock.mockReturnValue({ user: null, isPending: false });
    });

    const { rerender } = render(<ProfileView />);
    expect(await screen.findByText("AdaLovelace")).toBeInTheDocument();

    // Expand inline delete confirmation panel
    fireEvent.click(screen.getByRole("button", { name: /^delete account$/i }));

    const confirmBtn = screen.getByRole("button", {
      name: /permanently delete account/i,
    });
    expect(confirmBtn).toBeDisabled();

    const confirmInput = screen.getByLabelText(/type delete to confirm/i);
    fireEvent.change(confirmInput, { target: { value: "delete" } });
    expect(confirmBtn).toBeDisabled();

    fireEvent.change(confirmInput, { target: { value: "DELETE" } });
    expect(confirmBtn).toBeEnabled();

    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe("/api/account");
    expect(fetchMock.mock.calls[1]?.[1]).toEqual({
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmation: "DELETE" }),
    });
    await waitFor(() => {
      expect(signOutMock).toHaveBeenCalledTimes(1);
    });

    // Simulate session transitioning to signed-out after signOut() resolves
    rerender(<ProfileView />);

    expect(
      await screen.findByText(/your account has been permanently deleted\./i),
    ).toBeInTheDocument();
    const returnLink = screen.getByRole("link", {
      name: /return to solo arena/i,
    });
    expect(returnLink).toHaveAttribute("href", "/");
  });

  it("surfaces API errors inside the delete panel without wiping the profile view", async () => {
    useAuthSessionMock.mockReturnValue({
      user: {
        id: "user-1",
        email: "ada@example.com",
        displayName: "AdaLovelace",
        image: null,
        plan: "pro",
        role: "user",
      },
      isPending: false,
    });

    fetchMock
      .mockResolvedValueOnce(mockFetchJson(makeProfileResponse()))
      .mockResolvedValueOnce(
        mockFetchJson({ error: "DATABASE_NOT_CONFIGURED" }, 503),
      );

    render(<ProfileView />);
    expect(await screen.findByText("AdaLovelace")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^delete account$/i }));
    fireEvent.change(screen.getByLabelText(/type delete to confirm/i), {
      target: { value: "DELETE" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /permanently delete account/i }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/DATABASE_NOT_CONFIGURED/i);
    // Profile view remains visible and signOut was NOT called
    expect(screen.getByText("AdaLovelace")).toBeInTheDocument();
    expect(signOutMock).not.toHaveBeenCalled();
  });

  it("shows an error alert when guest social sign-in resolves {error}", async () => {
    signInSocialMock.mockResolvedValueOnce({
      error: { message: "OAuth sign-in rejected" },
    });

    render(<ProfileView />);

    fireEvent.click(
      screen.getByRole("button", { name: /continue with github/i }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("OAuth sign-in rejected");
    expect(signInSocialMock).toHaveBeenCalledWith({ provider: "github" });
  });

  it("toggles Public profile & match history via PUT /api/preferences, updates View public profile link, and surfaces errors", async () => {
    useAuthSessionMock.mockReturnValue({
      user: {
        id: "user-1",
        email: "ada@example.com",
        displayName: "AdaLovelace",
        image: null,
        plan: "pro",
        role: "user",
      },
      isPending: false,
    });

    fetchMock
      .mockResolvedValueOnce(
        mockFetchJson(
          makeProfileResponse({
            user: {
              id: "user-1",
              email: "ada@example.com",
              displayName: "AdaLovelace",
              image: null,
              plan: "pro",
              role: "user",
              profilePublic: true,
            },
          }),
        ),
      )
      .mockResolvedValueOnce(mockFetchJson({ error: "SERVER_ERROR" }, 500))
      .mockResolvedValueOnce(mockFetchJson({ profilePublic: false }, 200));

    render(<ProfileView />);
    expect(await screen.findByText("AdaLovelace")).toBeInTheDocument();

    const toggle = screen.getByRole("switch", {
      name: /public profile & match history/i,
    });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(
      screen.getByRole("link", { name: /view public profile/i }),
    ).toHaveAttribute("href", "/players/user-1");

    // Failed PUT keeps switch true and displays alert
    fireEvent.click(toggle);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/unable to update profile visibility/i);
    expect(toggle).toHaveAttribute("aria-checked", "true");

    // Successful PUT flips switch to false and hides View public profile link
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(toggle).toHaveAttribute("aria-checked", "false");
    });
    expect(
      screen.queryByRole("link", { name: /view public profile/i }),
    ).not.toBeInTheDocument();
    expect(String(fetchMock.mock.calls[2]?.[0])).toBe("/api/preferences");
    expect(fetchMock.mock.calls[2]?.[1]).toEqual({
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profilePublic: false }),
    });
  });
});
