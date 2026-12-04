import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generatePrompt, type CompletedSprint } from "@typing-game/shared";
import { PreferencesProvider, usePreferences } from "../PreferencesProvider";
import { TypingArena } from "../TypingArena";
import * as soundModule from "../../lib/sound";

function PreferenceControlsHarness() {
  const { updateVisual, selectFreePreset, startProPreview, updatePreviewLayout } =
    usePreferences();

  return (
    <div>
      <button
        type="button"
        onClick={() => updateVisual({ caretStyle: "block", soundEnabled: true })}
      >
        Enable Block Caret And Sound
      </button>
      <button
        type="button"
        onClick={() =>
          updateVisual({ showLiveWpm: false, showLiveAccuracy: false })
        }
      >
        Hide Live Metrics
      </button>
      <button type="button" onClick={() => selectFreePreset("arena")}>
        Use Arena Preset
      </button>
      <button
        type="button"
        onClick={() => {
          startProPreview();
          updatePreviewLayout({
            typingBoxWidth: "narrow",
            raceTrackPosition: "top",
          });
        }}
      >
        Start Narrow Pro Preview
      </button>
    </div>
  );
}

describe("TypingArena", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("renders an easy 30-word prompt immediately on mount without login or start button", () => {
    render(
      <PreferencesProvider>
        <TypingArena initialSeed={12345} />
      </PreferencesProvider>,
    );

    const arena = screen.getByTestId("typing-arena");
    expect(arena).toHaveAttribute("data-status", "idle");
    expect(arena).toHaveAttribute("data-difficulty", "easy");

    const words = arena.querySelectorAll("[data-word-index]");
    expect(words).toHaveLength(30);

    const input = screen.getByLabelText(/typing sprint input/i);
    expect(input).toHaveFocus();
    expect(screen.queryByRole("button", { name: /^start$/i })).not.toBeInTheDocument();
  });

  it("transitions from idle to running on first keystroke and advances past typos in free_flow mode", () => {
    const seed = 4242;
    const expectedPrompt = generatePrompt("easy", seed);
    const firstWord = expectedPrompt.words[0]!;
    const wrongChar = firstWord[0] === "z" ? "q" : "z";

    render(
      <PreferencesProvider>
        <TypingArena initialSeed={seed} />
      </PreferencesProvider>,
    );

    const arena = screen.getByTestId("typing-arena");
    const input = screen.getByLabelText(/typing sprint input/i);

    expect(arena).toHaveAttribute("data-status", "idle");

    // Type a wrong first character — starts the sprint and marks char as error.
    fireEvent.keyDown(input, { key: wrongChar });
    expect(arena).toHaveAttribute("data-status", "running");

    const firstWordEl = arena.querySelector('[data-word-index="0"]');
    const firstCharEl = firstWordEl?.querySelector('[data-char-index="0"]');
    expect(firstCharEl).toHaveAttribute("data-char-state", "error");

    // Pressing Space in free_flow advances to word 1 while preserving error highlight on word 0.
    fireEvent.keyDown(input, { key: " " });

    const secondWordEl = arena.querySelector('[data-word-index="1"]');
    expect(firstWordEl).toHaveAttribute("data-word-state", "completed");
    expect(secondWordEl).toHaveAttribute("data-word-state", "active");
    expect(firstWordEl?.querySelector('[data-char-index="0"]')).toHaveAttribute(
      "data-char-state",
      "error",
    );

    // Backspace on empty word 1 stays on word 1 (current word only).
    fireEvent.keyDown(input, { key: "Backspace" });
    expect(secondWordEl).toHaveAttribute("data-word-state", "active");
  });

  it("blocks paste and drop, ignores modifier keys, and reports pasteBlockedCount in onComplete", () => {
    const seed = 777;
    const expectedPrompt = generatePrompt("easy", seed);
    const onComplete = vi.fn<(result: CompletedSprint) => void>();

    render(
      <PreferencesProvider>
        <TypingArena initialSeed={seed} onComplete={onComplete} />
      </PreferencesProvider>,
    );

    const arena = screen.getByTestId("typing-arena");
    const input = screen.getByLabelText(/typing sprint input/i);

    // Modifier keys must not start the sprint or count as errors.
    for (const modKey of ["Shift", "Control", "Alt", "Meta", "CapsLock", "Escape"]) {
      fireEvent.keyDown(input, { key: modKey });
    }
    expect(arena).toHaveAttribute("data-status", "idle");
    expect(arena.querySelectorAll('[data-char-state="error"]')).toHaveLength(0);

    // Paste event must be prevented, must not insert text, and must increment paste-blocked count.
    const pasteEvent = createEvent.paste(input);
    fireEvent(input, pasteEvent);
    expect(pasteEvent.defaultPrevented).toBe(true);
    expect(arena).toHaveAttribute("data-status", "idle");
    expect(arena).toHaveAttribute("data-paste-blocked-count", "1");

    // Drop event must also be prevented and counted.
    const dropEvent = createEvent.drop(input);
    fireEvent(input, dropEvent);
    expect(dropEvent.defaultPrevented).toBe(true);
    expect(arena).toHaveAttribute("data-paste-blocked-count", "2");

    // Complete the entire prompt cleanly.
    const fullText = expectedPrompt.text;
    for (let i = 0; i < fullText.length; i += 1) {
      fireEvent.keyDown(input, { key: fullText[i]! });
    }

    expect(arena).toHaveAttribute("data-status", "finished");
    expect(onComplete).toHaveBeenCalledTimes(1);
    const completed = onComplete.mock.calls[0]![0];
    expect(completed.telemetry.pasteBlockedCount).toBe(2);
    expect(completed.uncorrectedErrors).toBe(0);
    expect(completed.metrics.accuracyBps).toBe(10_000);

    // Clicking Restart from the finished summary resets to idle and refocuses the input.
    fireEvent.click(screen.getByRole("button", { name: /restart/i }));
    expect(arena).toHaveAttribute("data-status", "idle");
    expect(arena).toHaveAttribute("data-paste-blocked-count", "0");
    expect(screen.getByLabelText(/typing sprint input/i)).toHaveFocus();
  });

  it("cancels active 1s intervals and resets cleanly on mid-sprint difficulty switch and Tab+Enter restart", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(new Date("2026-12-04T12:00:00.000Z"));
    const user = userEvent.setup({ delay: null });

    const seed = 9999;
    const easyPrompt = generatePrompt("easy", seed);

    render(
      <PreferencesProvider>
        <TypingArena initialSeed={seed} />
      </PreferencesProvider>,
    );

    const arena = screen.getByTestId("typing-arena");
    const input = screen.getByLabelText(/typing sprint input/i);

    // Start sprint and advance 3 seconds.
    fireEvent.keyDown(input, { key: easyPrompt.words[0]![0]! });
    expect(arena).toHaveAttribute("data-status", "running");

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByTestId("hud-elapsed")).toHaveAttribute("data-elapsed-sec", "3");

    // Mid-sprint switch to Medium must cancel interval and reset cleanly to idle.
    fireEvent.click(screen.getByRole("button", { name: /^medium$/i }));

    expect(arena).toHaveAttribute("data-status", "idle");
    expect(arena).toHaveAttribute("data-difficulty", "medium");
    expect(arena.querySelectorAll("[data-word-index]")).toHaveLength(45);
    expect(screen.getByTestId("hud-elapsed")).toHaveAttribute("data-elapsed-sec", "0");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");

    // Advancing timers while idle must NOT leak stale ticks from previous interval.
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByTestId("hud-elapsed")).toHaveAttribute("data-elapsed-sec", "0");

    // Switch to Hard and verify hard passage renders in idle.
    fireEvent.click(screen.getByRole("button", { name: /^hard$/i }));
    expect(arena).toHaveAttribute("data-difficulty", "hard");
    expect(arena).toHaveAttribute("data-status", "idle");
    const hardWordsBefore = Array.from(
      arena.querySelectorAll("[data-word-index]"),
    ).map((el) => el.textContent);
    expect(hardWordsBefore.length).toBeGreaterThanOrEqual(50);

    // Start typing in Hard and advance 2 seconds.
    const focusedInput = screen.getByLabelText(/typing sprint input/i);
    expect(focusedInput).toHaveFocus();
    fireEvent.keyDown(focusedInput, { key: hardWordsBefore[0]![0]! });
    expect(arena).toHaveAttribute("data-status", "running");

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByTestId("hud-elapsed")).toHaveAttribute("data-elapsed-sec", "2");

    // Tab + Enter quick restart cancels interval, generates fresh prompt, resets to idle.
    await user.keyboard("{Tab}{Enter}");

    expect(arena).toHaveAttribute("data-status", "idle");
    expect(screen.getByTestId("hud-elapsed")).toHaveAttribute("data-elapsed-sec", "0");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    const hardWordsAfter = Array.from(
      arena.querySelectorAll("[data-word-index]"),
    ).map((el) => el.textContent);
    expect(hardWordsAfter.join(" ")).not.toBe(hardWordsBefore.join(" "));

    // Advancing timers after restart must NOT tick while idle.
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByTestId("hud-elapsed")).toHaveAttribute("data-elapsed-sec", "0");
  });

  it("honors layout typingBoxWidth, visual caretStyle/HUD toggles/sound, and Pro Preview banner", () => {
    const playSpy = vi.spyOn(soundModule, "playKeyClick").mockImplementation(() => {});
    const seed = 31415;
    const expectedPrompt = generatePrompt("easy", seed);

    render(
      <PreferencesProvider>
        <PreferenceControlsHarness />
        <TypingArena initialSeed={seed} />
      </PreferencesProvider>,
    );

    const arena = screen.getByTestId("typing-arena");
    expect(arena).toHaveAttribute("data-box-width", "standard");
    expect(arena).toHaveAttribute("data-caret-style", "bar");
    expect(screen.queryByText(/previewing pro layout/i)).not.toBeInTheDocument();

    // Update caret style + enable sound.
    fireEvent.click(
      screen.getByRole("button", { name: /enable block caret and sound/i }),
    );
    expect(arena).toHaveAttribute("data-caret-style", "block");

    const input = screen.getByLabelText(/typing sprint input/i);
    const firstChar = expectedPrompt.words[0]![0]!;
    const wrongSecond = expectedPrompt.words[0]![1] === "z" ? "q" : "z";

    fireEvent.keyDown(input, { key: firstChar });
    expect(playSpy).toHaveBeenCalledWith("normal");

    fireEvent.keyDown(input, { key: wrongSecond });
    expect(playSpy).toHaveBeenCalledWith("error");

    // Select built-in Arena preset -> wide box width.
    fireEvent.click(screen.getByRole("button", { name: /use arena preset/i }));
    expect(arena).toHaveAttribute("data-box-width", "wide");

    // Start Pro Preview with narrow width + top race track slot -> banner appears.
    fireEvent.click(
      screen.getByRole("button", { name: /start narrow pro preview/i }),
    );
    expect(arena).toHaveAttribute("data-box-width", "narrow");
    expect(screen.getByText(/previewing pro layout/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /settings/i })).toHaveAttribute(
      "href",
      "/settings",
    );
    expect(screen.getByTestId("race-track-preview-slot")).toBeInTheDocument();

    // Exit preview restores saved Arena preset (wide) and hides banner.
    fireEvent.click(screen.getByRole("button", { name: /exit preview/i }));
    expect(screen.queryByText(/previewing pro layout/i)).not.toBeInTheDocument();
    expect(arena).toHaveAttribute("data-box-width", "wide");

    // Hiding live WPM & Accuracy removes them from LiveHud.
    expect(screen.getByTestId("hud-wpm")).toBeInTheDocument();
    expect(screen.getByTestId("hud-accuracy")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /hide live metrics/i }));
    expect(screen.queryByTestId("hud-wpm")).not.toBeInTheDocument();
    expect(screen.queryByTestId("hud-accuracy")).not.toBeInTheDocument();
  });

  it("supports Tab+Enter restart directly from the finished sprint summary", async () => {
    const user = userEvent.setup({ delay: null });
    const seed = 5555;
    const expectedPrompt = generatePrompt("easy", seed);

    render(
      <PreferencesProvider>
        <button type="button">Simulated Nav Link</button>
        <TypingArena initialSeed={seed} />
      </PreferencesProvider>,
    );

    const arena = screen.getByTestId("typing-arena");
    const input = screen.getByLabelText(/typing sprint input/i);

    for (let i = 0; i < expectedPrompt.text.length; i += 1) {
      fireEvent.keyDown(input, { key: expectedPrompt.text[i]! });
    }

    expect(arena).toHaveAttribute("data-status", "finished");
    expect(screen.getByTestId("sprint-summary")).toHaveFocus();

    await user.keyboard("{Tab}{Enter}");

    expect(arena).toHaveAttribute("data-status", "idle");
    const wordsAfter = Array.from(arena.querySelectorAll("[data-word-index]")).map(
      (el) => el.textContent,
    );
    expect(wordsAfter.join(" ")).not.toBe(expectedPrompt.text);
    expect(screen.getByLabelText(/typing sprint input/i)).toHaveFocus();
  });

  it("shows implausible speed unranked reason instead of < 85% accuracy when accuracy is 100% and !isPlausible", () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(new Date("2026-12-04T12:00:00.000Z"));

    const seed = 8080;
    const expectedPrompt = generatePrompt("easy", seed);
    const onComplete = vi.fn<(result: CompletedSprint) => void>();

    render(
      <PreferencesProvider>
        <TypingArena initialSeed={seed} onComplete={onComplete} />
      </PreferencesProvider>,
    );

    const input = screen.getByLabelText(/typing sprint input/i);
    const fullText = expectedPrompt.text;

    for (let i = 0; i < fullText.length - 1; i += 1) {
      fireEvent.keyDown(input, { key: fullText[i]! });
    }

    // Complete 30 words in 1 second -> > 1,000 WPM (100% accuracy, !isPlausible).
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    fireEvent.keyDown(input, { key: fullText[fullText.length - 1]! });

    expect(onComplete).toHaveBeenCalledTimes(1);
    const completed = onComplete.mock.calls[0]![0];
    expect(completed.metrics.accuracyBps).toBe(10_000);
    expect(completed.metrics.isPlausible).toBe(false);
    expect(completed.metrics.isLeaderboardEligible).toBe(false);

    const summary = screen.getByTestId("sprint-summary");
    expect(summary).toHaveTextContent(/unranked \(implausible speed\)/i);
    expect(summary).not.toHaveTextContent(/< 85% accuracy/i);
  });
});
