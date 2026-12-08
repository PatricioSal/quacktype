import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicRoomsResponse } from "@typing-game/shared";
import { MultiplayerLobby } from "../MultiplayerLobby";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
  }),
}));

const BASE_URL = "https://rt.example.com";

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makePublicRoomsResponse(
  rooms: PublicRoomsResponse["rooms"] = [
    {
      roomCode: "AB2C3D",
      difficulty: "easy",
      playerCount: 2,
      maxPlayers: 4,
      status: "waiting",
      createdAt: 1700000000000,
    },
  ],
): PublicRoomsResponse {
  return { rooms };
}

describe("MultiplayerLobby", () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

  beforeEach(() => {
    fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    pushMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("renders Quick Play, Create Private Room, Join by Room Code, difficulty selector, and public rooms showing 2 / 4", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(makePublicRoomsResponse()));

    render(<MultiplayerLobby realtimeBaseUrl={BASE_URL} />);

    const difficultyGroup = screen.getByRole("group", { name: "Difficulty" });
    expect(
      within(difficultyGroup).getByRole("button", { name: /easy/i }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      within(difficultyGroup).getByRole("button", { name: /medium/i }),
    ).toHaveAttribute("aria-pressed", "false");
    expect(
      within(difficultyGroup).getByRole("button", { name: /hard/i }),
    ).toHaveAttribute("aria-pressed", "false");

    expect(
      screen.getByRole("button", { name: /quick play/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /create private room/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/room code/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /join room/i }),
    ).toBeInTheDocument();

    expect(await screen.findByText("AB2C3D")).toBeInTheDocument();
    expect(screen.getByText("2 / 4")).toBeInTheDocument();

    const joinLink = screen.getByRole("link", { name: /^join$/i });
    expect(joinLink).toHaveAttribute("href", "/room/AB2C3D");
  });

  it("clicking Quick Play posts to /public/quick-match with selected difficulty and navigates to /room/<CODE>", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(makePublicRoomsResponse([])))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            roomCode: "QM4567",
            inviteUrl: "/room/QM4567",
            visibility: "public",
            difficulty: "medium",
            created: true,
          },
          201,
        ),
      );

    render(<MultiplayerLobby realtimeBaseUrl={BASE_URL} />);

    const difficultyGroup = screen.getByRole("group", { name: "Difficulty" });
    fireEvent.click(
      within(difficultyGroup).getByRole("button", { name: /medium/i }),
    );
    expect(
      within(difficultyGroup).getByRole("button", { name: /medium/i }),
    ).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: /quick play/i }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/room/QM4567");
    });

    expect(fetchMock).toHaveBeenCalledWith(
      `${BASE_URL}/public/quick-match`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ difficulty: "medium" }),
      }),
    );
  });

  it("clicking Create Private Room posts to /rooms with selected difficulty and navigates to /room/<CODE>", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(makePublicRoomsResponse([])))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            roomCode: "PR9876",
            inviteUrl: "/room/PR9876",
            visibility: "private",
            difficulty: "hard",
          },
          201,
        ),
      );

    render(<MultiplayerLobby realtimeBaseUrl={BASE_URL} />);

    const difficultyGroup = screen.getByRole("group", { name: "Difficulty" });
    fireEvent.click(
      within(difficultyGroup).getByRole("button", { name: /hard/i }),
    );

    fireEvent.click(
      screen.getByRole("button", { name: /create private room/i }),
    );

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/room/PR9876");
    });

    expect(fetchMock).toHaveBeenCalledWith(
      `${BASE_URL}/rooms`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ difficulty: "hard" }),
      }),
    );
  });

  it("shows loading state while action is in flight and inline error when server fails", async () => {
    let resolveQuickMatch!: (res: Response) => void;
    const pendingQuickMatch = new Promise<Response>((resolve) => {
      resolveQuickMatch = resolve;
    });

    fetchMock
      .mockResolvedValueOnce(jsonResponse(makePublicRoomsResponse([])))
      .mockReturnValueOnce(pendingQuickMatch);

    render(<MultiplayerLobby realtimeBaseUrl={BASE_URL} />);

    const quickPlayBtn = screen.getByRole("button", { name: /quick play/i });
    const createPrivateBtn = screen.getByRole("button", {
      name: /create private room/i,
    });

    fireEvent.click(quickPlayBtn);

    expect(quickPlayBtn).toBeDisabled();
    expect(createPrivateBtn).toBeDisabled();

    resolveQuickMatch(
      jsonResponse(
        { code: "RATE_LIMITED", message: "Too many rooms created" },
        429,
      ),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /too many rooms created/i,
    );
    expect(pushMock).not.toHaveBeenCalled();
    expect(quickPlayBtn).toBeEnabled();
    expect(createPrivateBtn).toBeEnabled();
  });

  it("validates room codes before navigating (rejects 0O1IAB, normalizes ' ab2c3d ')", () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(makePublicRoomsResponse([])));

    render(<MultiplayerLobby realtimeBaseUrl={BASE_URL} />);

    const input = screen.getByLabelText(/room code/i);
    const joinBtn = screen.getByRole("button", { name: /join room/i });

    fireEvent.change(input, { target: { value: "0O1IAB" } });
    fireEvent.click(joinBtn);

    expect(screen.getByRole("alert")).toHaveTextContent(
      /6-character room code/i,
    );
    expect(pushMock).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: " ab2c3d " } });
    fireEvent.click(joinBtn);

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(pushMock).toHaveBeenCalledWith("/room/AB2C3D");
  });

  it("polls /public/rooms on mount and again after 5,000 ms, and cleans up on unmount", async () => {
    vi.useFakeTimers();

    fetchMock
      .mockResolvedValueOnce(jsonResponse(makePublicRoomsResponse([])))
      .mockResolvedValueOnce(
        jsonResponse(
          makePublicRoomsResponse([
            {
              roomCode: "CD4E5F",
              difficulty: "medium",
              playerCount: 3,
              maxPlayers: 4,
              status: "waiting",
              createdAt: 1700000005000,
            },
          ]),
        ),
      );

    const { unmount } = render(
      <MultiplayerLobby realtimeBaseUrl={BASE_URL} pollIntervalMs={5_000} />,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(`${BASE_URL}/public/rooms`, {
      method: "GET",
    });
    expect(
      screen.getByText(/no open public rooms right now/i),
    ).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByText("CD4E5F")).toBeInTheDocument();
    expect(screen.getByText("3 / 4")).toBeInTheDocument();

    unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("displays a graceful offline notice without crashing when fetch rejects", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    render(<MultiplayerLobby realtimeBaseUrl={BASE_URL} />);

    expect(
      await screen.findByText(/realtime server is currently unreachable/i),
    ).toBeInTheDocument();
  });

  it("displays a graceful offline notice without fetching when realtimeBaseUrl is null", () => {
    render(<MultiplayerLobby realtimeBaseUrl={null} />);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      screen.getByText(/multiplayer realtime server is not configured/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /quick play/i })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: /create private room/i }),
    ).toBeDisabled();
  });

  it("pauses polling while document.hidden is true and fetches immediately when becoming visible", async () => {
    vi.useFakeTimers();
    let hidden = false;
    const originalDescriptor = Object.getOwnPropertyDescriptor(
      Document.prototype,
      "hidden",
    );
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hidden,
    });

    try {
      fetchMock
        .mockResolvedValueOnce(jsonResponse(makePublicRoomsResponse([])))
        .mockResolvedValueOnce(
          jsonResponse(
            makePublicRoomsResponse([
              {
                roomCode: "VS789A",
                difficulty: "hard",
                playerCount: 2,
                maxPlayers: 4,
                status: "waiting",
                createdAt: 1700000010000,
              },
            ]),
          ),
        )
        .mockResolvedValueOnce(
          jsonResponse(
            makePublicRoomsResponse([
              {
                roomCode: "VS789A",
                difficulty: "hard",
                playerCount: 3,
                maxPlayers: 4,
                status: "waiting",
                createdAt: 1700000015000,
              },
            ]),
          ),
        );

      render(
        <MultiplayerLobby realtimeBaseUrl={BASE_URL} pollIntervalMs={5_000} />,
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Hide tab and advance multiple poll intervals -> no polls should fire.
      hidden = true;
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000);
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Show tab -> immediate fetch fires, and normal polling resumes.
      hidden = false;
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(screen.getByText("VS789A")).toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
      });
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(screen.getByText("3 / 4")).toBeInTheDocument();
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(document, "hidden", originalDescriptor);
      } else {
        delete (document as unknown as { hidden?: boolean }).hidden;
      }
    }
  });
});
