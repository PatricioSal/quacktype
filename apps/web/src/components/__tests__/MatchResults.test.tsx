import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CompletedSprint } from "@typing-game/shared";
import { MatchResults } from "../MatchResults";

function makeSummary(overrides: Partial<CompletedSprint> = {}): CompletedSprint {
  return {
    difficulty: "medium",
    promptSeed: 424242,
    metrics: {
      wpmTenths: 1043,
      grossWpmTenths: 1120,
      accuracyBps: 9850,
      isLeaderboardEligible: true,
      isPlausible: true,
    },
    elapsedMs: 18_400,
    buckets: [
      { second: 1, wpmTenths: 950, errors: 0 },
      { second: 2, wpmTenths: 1020, errors: 1 },
      { second: 3, wpmTenths: 1043, errors: 0 },
    ],
    hardestWords: [
      { wordIndex: 12, word: "rhythm", durationMs: 920, errors: 2 },
      { wordIndex: 4, word: "through", durationMs: 780, errors: 1 },
      { wordIndex: 21, word: "keyboard", durationMs: 650, errors: 0 },
    ],
    telemetry: {
      meanIkiMs: 115,
      stdDevIkiMs: 28,
      pasteBlockedCount: 0,
    },
    correctedErrors: 3,
    uncorrectedErrors: 1,
    ...overrides,
  };
}

describe("MatchResults", () => {
  afterEach(() => {
    cleanup();
  });

  it("displays formatted Net WPM, Gross WPM, Accuracy, Elapsed Time, error breakdown, top-3 hardest words, and Guest CTA", () => {
    render(
      <MatchResults
        summary={makeSummary()}
        onRestart={vi.fn()}
        onChangeDifficulty={vi.fn()}
      />,
    );

    const panel = screen.getByTestId("sprint-summary");
    expect(panel).toHaveTextContent("104.3");
    expect(panel).toHaveTextContent("112.0");
    expect(panel).toHaveTextContent("98.5%");
    expect(panel).toHaveTextContent("18.4s");

    expect(panel).toHaveTextContent(/corrected errors:\s*3/i);
    expect(panel).toHaveTextContent(/uncorrected errors:\s*1/i);

    expect(panel).toHaveTextContent("rhythm");
    expect(panel).toHaveTextContent("through");
    expect(panel).toHaveTextContent("keyboard");

    expect(panel).toHaveTextContent(
      /Sign in to save your Personal Best to the Global Leaderboard/i,
    );
    const signInLink = screen.getByRole("link", { name: /^sign in$/i });
    expect(signInLink).toHaveAttribute("href", "/profile");
    expect(panel).not.toHaveTextContent(/launching in Phase 2/i);
    expect(panel).toHaveTextContent(/ranked eligible/i);
    expect(panel).not.toHaveTextContent(/unranked/i);
  });

  it('displays "Unranked (< 85% accuracy)" badge when accuracyBps < 8500 and implausible speed badge when !isPlausible', () => {
    const lowAccuracy = makeSummary({
      metrics: {
        wpmTenths: 820,
        grossWpmTenths: 960,
        accuracyBps: 8120,
        isLeaderboardEligible: false,
        isPlausible: true,
      },
    });

    const { rerender } = render(
      <MatchResults
        summary={lowAccuracy}
        onRestart={vi.fn()}
        onChangeDifficulty={vi.fn()}
      />,
    );

    expect(screen.getByTestId("sprint-summary")).toHaveTextContent(
      "Unranked (< 85% accuracy)",
    );

    const implausible = makeSummary({
      metrics: {
        wpmTenths: 3200,
        grossWpmTenths: 3200,
        accuracyBps: 10_000,
        isLeaderboardEligible: false,
        isPlausible: false,
      },
    });

    rerender(
      <MatchResults
        summary={implausible}
        onRestart={vi.fn()}
        onChangeDifficulty={vi.fn()}
      />,
    );

    const panel = screen.getByTestId("sprint-summary");
    expect(panel).toHaveTextContent("Unranked (implausible speed)");
    expect(panel).not.toHaveTextContent("< 85% accuracy");
  });

  it("honors sparklinePosition: hidden omits SVG, while bottom and sidebar render it", () => {
    const { rerender } = render(
      <MatchResults
        summary={makeSummary()}
        sparklinePosition="hidden"
        onRestart={vi.fn()}
        onChangeDifficulty={vi.fn()}
      />,
    );

    expect(screen.getByTestId("sprint-summary")).toHaveAttribute(
      "data-sparkline-position",
      "hidden",
    );
    expect(screen.queryByRole("img", { name: /wpm/i })).not.toBeInTheDocument();

    rerender(
      <MatchResults
        summary={makeSummary()}
        sparklinePosition="bottom"
        onRestart={vi.fn()}
        onChangeDifficulty={vi.fn()}
      />,
    );
    expect(screen.getByTestId("sprint-summary")).toHaveAttribute(
      "data-sparkline-position",
      "bottom",
    );
    expect(screen.getByRole("img", { name: /wpm/i })).toBeInTheDocument();

    rerender(
      <MatchResults
        summary={makeSummary()}
        sparklinePosition="sidebar"
        onRestart={vi.fn()}
        onChangeDifficulty={vi.fn()}
      />,
    );
    expect(screen.getByTestId("sprint-summary")).toHaveAttribute(
      "data-sparkline-position",
      "sidebar",
    );
    expect(screen.getByRole("img", { name: /wpm/i })).toBeInTheDocument();
  });

  it("invokes onRestart on Next Sprint click and onChangeDifficulty on difficulty pill click", () => {
    const onRestart = vi.fn();
    const onChangeDifficulty = vi.fn();

    render(
      <MatchResults
        summary={makeSummary({ difficulty: "easy" })}
        onRestart={onRestart}
        onChangeDifficulty={onChangeDifficulty}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /next sprint/i }));
    expect(onRestart).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /^hard$/i }));
    expect(onChangeDifficulty).toHaveBeenCalledWith("hard");
  });

  it("renders signed-in settlement statuses instead of the guest sign-in CTA", () => {
    const { rerender } = render(
      <MatchResults
        summary={makeSummary()}
        settlement={{ status: "saving" }}
        onRestart={vi.fn()}
        onChangeDifficulty={vi.fn()}
      />,
    );

    const statusEl = () => screen.getByTestId("settlement-status");
    expect(statusEl()).toHaveTextContent(/saving sprint/i);
    expect(screen.getByTestId("sprint-summary")).not.toHaveTextContent(
      /Sign in to save your Personal Best/i,
    );

    rerender(
      <MatchResults
        summary={makeSummary()}
        settlement={{
          status: "saved",
          isNewPersonalBest: true,
          isRanked: true,
          flagged: false,
        }}
        onRestart={vi.fn()}
        onChangeDifficulty={vi.fn()}
      />,
    );
    expect(statusEl()).toHaveTextContent("New Personal Best!");

    rerender(
      <MatchResults
        summary={makeSummary()}
        settlement={{
          status: "saved",
          isNewPersonalBest: false,
          isRanked: true,
          flagged: false,
        }}
        onRestart={vi.fn()}
        onChangeDifficulty={vi.fn()}
      />,
    );
    expect(statusEl()).toHaveTextContent("Saved to Profile");

    rerender(
      <MatchResults
        summary={makeSummary()}
        settlement={{
          status: "saved",
          isNewPersonalBest: false,
          isRanked: false,
          flagged: false,
        }}
        onRestart={vi.fn()}
        onChangeDifficulty={vi.fn()}
      />,
    );
    expect(statusEl()).toHaveTextContent("Unranked — saved to history");

    rerender(
      <MatchResults
        summary={makeSummary()}
        settlement={{
          status: "saved",
          isNewPersonalBest: false,
          isRanked: false,
          flagged: true,
        }}
        onRestart={vi.fn()}
        onChangeDifficulty={vi.fn()}
      />,
    );
    expect(statusEl()).toHaveTextContent("Unranked — saved to history");

    rerender(
      <MatchResults
        summary={makeSummary()}
        settlement={{ status: "error" }}
        onRestart={vi.fn()}
        onChangeDifficulty={vi.fn()}
      />,
    );
    expect(statusEl()).toHaveTextContent(/could not save sprint/i);
  });
});
