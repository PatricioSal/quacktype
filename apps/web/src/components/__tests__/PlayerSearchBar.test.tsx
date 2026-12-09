import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayerSearchResponse } from "@typing-game/shared";
import { PlayerSearchBar } from "../PlayerSearchBar";

function mockFetchJson(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("PlayerSearchBar", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("makes zero fetches on mount, validates invalid/short inputs client-side, and renders clickable player results on submit", async () => {
    render(<PlayerSearchBar />);
    expect(fetchMock).not.toHaveBeenCalled();

    const input = screen.getByRole("searchbox", {
      name: /search players by display name/i,
    });

    // Rejects short input (<2 chars) without fetching
    fireEvent.change(input, { target: { value: "a" } });
    expect(
      screen.getByText(/enter at least 2 characters/i),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    // Rejects email-like input without fetching
    fireEvent.change(input, { target: { value: "ada@example.com" } });
    expect(
      screen.getByText(/use only letters, numbers, spaces, hyphens, or underscores/i),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    const payload: PlayerSearchResponse = {
      query: "Ada",
      players: [
        {
          id: "user-ada",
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
    fetchMock.mockResolvedValueOnce(mockFetchJson(payload));

    fireEvent.change(input, { target: { value: "Ada" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("/api/players?q=Ada");

    const link = await screen.findByRole("link", { name: /AdaLovelace/i });
    expect(link).toHaveAttribute("href", "/players/user-ada");
    expect(link).toHaveTextContent("Best 112.4 WPM");
    expect(link).toHaveTextContent("12 games");

    // Pressing Escape clears input and results
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveValue("");
    expect(
      screen.queryByRole("link", { name: /AdaLovelace/i }),
    ).not.toBeInTheDocument();
  });

  it("renders empty state and 429 rate-limit alert cleanly", async () => {
    fetchMock
      .mockResolvedValueOnce(
        mockFetchJson({ query: "NoMatch", players: [] } satisfies PlayerSearchResponse),
      )
      .mockResolvedValueOnce(mockFetchJson({ error: "RATE_LIMITED" }, 429));

    render(<PlayerSearchBar />);
    const input = screen.getByRole("searchbox", {
      name: /search players by display name/i,
    });

    fireEvent.change(input, { target: { value: "NoMatch" } });
    fireEvent.submit(input.closest("form")!);

    expect(
      await screen.findByText(/no public players found matching/i),
    ).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "Other" } });
    fireEvent.submit(input.closest("form")!);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/too many searches right now/i);
  });
});
