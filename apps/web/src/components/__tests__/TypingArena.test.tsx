import { act, cleanup, createEvent, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generatePrompt, type CompletedSprint } from "@typing-game/shared";
import { PreferencesProvider, usePreferences } from "../PreferencesProvider";
import { TypingArena } from "../TypingArena";
import * as authClientModule from "../../lib/auth-client";
import * as soundModule from "../../lib/sound";

function PreferenceControlsHarness() {
  const { updateVisual, selectFreePreset } = usePreferences();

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
    expect(arena).toHaveTextContent("30 words");
    expect(arena).not.toHaveTextContent("30 words (30 words)");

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

    // Finished screen hides duplicate top Difficulty and bottom Restart bars.
    expect(
      screen.queryByRole("group", { name: /^difficulty$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^restart$/i }),
    ).not.toBeInTheDocument();

    // Clicking Next Sprint from the finished summary resets to idle and refocuses the input.
    fireEvent.click(screen.getByRole("button", { name: /next sprint/i }));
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

    // Switch to Hard and verify hard passage renders in idle with (Passage) hint.
    fireEvent.click(screen.getByRole("button", { name: /^hard$/i }));
    expect(arena).toHaveAttribute("data-difficulty", "hard");
    expect(arena).toHaveAttribute("data-status", "idle");
    expect(arena).toHaveTextContent(/words \(Passage\)/);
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

  it("honors layout typingBoxWidth and visual caretStyle/HUD toggles/sound", () => {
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
    expect(playSpy).toHaveBeenCalledWith("normal", "classic");

    fireEvent.keyDown(input, { key: wrongSecond });
    expect(playSpy).toHaveBeenCalledWith("error", "classic");

    // Select built-in Arena preset -> wide box width.
    fireEvent.click(screen.getByRole("button", { name: /use arena preset/i }));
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
    expect(
      screen.queryByRole("group", { name: /^difficulty$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^restart$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("group", { name: /quick difficulty switch/i }),
    ).toBeInTheDocument();

    // First Tab from summaryRef lands directly on MatchResults' Next Sprint button.
    await user.keyboard("{Tab}");
    expect(screen.getByRole("button", { name: /next sprint/i })).toHaveFocus();

    await user.keyboard("{Enter}");

    expect(arena).toHaveAttribute("data-status", "idle");
    const wordsAfter = Array.from(arena.querySelectorAll("[data-word-index]")).map(
      (el) => el.textContent,
    );
    expect(wordsAfter.join(" ")).not.toBe(expectedPrompt.text);
    expect(screen.getByLabelText(/typing sprint input/i)).toHaveFocus();
  });

  it("supports mobile/IME Unidentified keydown + change fallback for insertion and backspace", () => {
    const playSpy = vi.spyOn(soundModule, "playKeyClick").mockImplementation(() => {});
    const seed = 6060;
    const expectedPrompt = generatePrompt("easy", seed);
    const firstWord = expectedPrompt.words[0]!;
    const secondWord = expectedPrompt.words[1]!;

    render(
      <PreferencesProvider>
        <PreferenceControlsHarness />
        <TypingArena initialSeed={seed} />
      </PreferencesProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /enable block caret and sound/i }),
    );

    const arena = screen.getByTestId("typing-arena");
    const input = screen.getByLabelText(/typing sprint input/i) as HTMLInputElement;
    expect(input.value).toBe("\u200B");

    // Simulate mobile/IME virtual keyboard inserting first character.
    const keyDownEvent = createEvent.keyDown(input, {
      key: "Unidentified",
      keyCode: 229,
    });
    fireEvent(input, keyDownEvent);
    expect(keyDownEvent.defaultPrevented).toBe(false);

    fireEvent.change(input, { target: { value: `\u200B${firstWord[0]!}` } });
    expect(arena).toHaveAttribute("data-status", "running");
    expect(input.value).toBe("\u200B");
    expect(playSpy).toHaveBeenCalledWith("normal", "classic");

    const firstWordEl = arena.querySelector('[data-word-index="0"]');
    expect(firstWordEl?.querySelector('[data-char-index="0"]')).toHaveAttribute(
      "data-char-state",
      "correct",
    );

    // Simulate mobile/IME Backspace deleting the sentinel character.
    fireEvent.keyDown(input, { key: "Unidentified", keyCode: 229 });
    fireEvent.change(input, { target: { value: "" } });
    expect(input.value).toBe("\u200B");
    expect(firstWordEl?.querySelector('[data-char-index="0"]')).toHaveAttribute(
      "data-char-state",
      "pending",
    );

    // Simulate mobile/IME committing the full first word + space, plus first char of second word.
    fireEvent.keyDown(input, { key: "Unidentified", keyCode: 229 });
    fireEvent.change(input, {
      target: { value: `\u200B${firstWord} ${secondWord[0]!}` },
    });
    expect(input.value).toBe("\u200B");
    expect(firstWordEl).toHaveAttribute("data-word-state", "completed");

    const secondWordEl = arena.querySelector('[data-word-index="1"]');
    expect(secondWordEl).toHaveAttribute("data-word-state", "active");
    expect(secondWordEl?.querySelector('[data-char-index="0"]')).toHaveAttribute(
      "data-char-state",
      "correct",
    );
    expect(secondWordEl?.querySelector('[data-char-index="1"]')).toHaveAttribute(
      "data-char-state",
      "pending",
    );
  });

  it("does not double-fire normal desktop keystrokes through both onKeyDown and onChange", async () => {
    const user = userEvent.setup({ delay: null });
    const seed = 7070;
    const expectedPrompt = generatePrompt("easy", seed);
    const firstWord = expectedPrompt.words[0]!;

    render(
      <PreferencesProvider>
        <TypingArena initialSeed={seed} />
      </PreferencesProvider>,
    );

    const arena = screen.getByTestId("typing-arena");
    const input = screen.getByLabelText(/typing sprint input/i) as HTMLInputElement;
    expect(input).toHaveFocus();
    expect(input.value).toBe("\u200B");

    // Type the first two characters via realistic desktop keyboard events.
    await user.keyboard(firstWord.slice(0, 2));

    const firstWordEl = arena.querySelector('[data-word-index="0"]');
    expect(firstWordEl?.querySelector('[data-char-index="0"]')).toHaveAttribute(
      "data-char-state",
      "correct",
    );
    expect(firstWordEl?.querySelector('[data-char-index="1"]')).toHaveAttribute(
      "data-char-state",
      "correct",
    );
    // Caret must sit at char 2 (not char 4 from double-firing).
    expect(firstWordEl?.querySelector('[data-char-index="2"]')).toHaveAttribute(
      "data-caret-active",
      "true",
    );
    expect(firstWordEl?.querySelector('[data-char-index="2"]')).toHaveAttribute(
      "data-char-state",
      "pending",
    );

    // Backspace once must delete only char 1 (caret back to char 1, not char 0).
    await user.keyboard("{Backspace}");
    expect(firstWordEl?.querySelector('[data-char-index="0"]')).toHaveAttribute(
      "data-char-state",
      "correct",
    );
    expect(firstWordEl?.querySelector('[data-char-index="1"]')).toHaveAttribute(
      "data-char-state",
      "pending",
    );
    expect(firstWordEl?.querySelector('[data-char-index="1"]')).toHaveAttribute(
      "data-caret-active",
      "true",
    );
    expect(input.value).toBe("\u200B");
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

  it("makes ZERO fetch calls for guest users across mount, completion, restart, and difficulty switch", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const seed = 9191;
    const expectedPrompt = generatePrompt("easy", seed);

    render(
      <PreferencesProvider>
        <TypingArena initialSeed={seed} />
      </PreferencesProvider>,
    );

    const input = screen.getByLabelText(/typing sprint input/i);
    for (let i = 0; i < expectedPrompt.text.length; i += 1) {
      fireEvent.keyDown(input, { key: expectedPrompt.text[i]! });
    }

    expect(screen.getByTestId("sprint-summary")).toHaveTextContent(
      /Sign in to save your Personal Best/i,
    );

    fireEvent.click(screen.getByRole("button", { name: /next sprint/i }));
    fireEvent.click(screen.getByRole("button", { name: /^medium$/i }));

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("fetches /api/singleplayer/start and POSTs /api/singleplayer/finish for signed-in users and shows settlement banner", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-signed-in",
        email: "alice@example.com",
        displayName: "Alice",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    const serverSeed = 543210;
    const serverPrompt = generatePrompt("easy", serverSeed);
    const sessionId = "11111111-1111-4111-8111-111111111111";

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === "/api/preferences") {
        return new Response(
          JSON.stringify({
            visualSettings: {
              theme: "obsidian",
              fontFamily: "jetbrains-mono",
              fontSize: "md",
              caretStyle: "bar",
              smoothCaret: true,
              showLiveWpm: true,
              showLiveAccuracy: true,
              soundEnabled: false,
            },
            activeLayout: {
              presetId: "minimal",
              raceTrackPosition: "hidden",
              typingBoxWidth: "standard",
              sparklinePosition: "bottom",
              rivalDisplay: "inline-cursors",
              hudDensity: "compact",
            },
            displayName: "Alice",
            plan: "free",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/singleplayer/start") {
        return new Response(
          JSON.stringify({
            token: "signed-token-abc",
            sessionId,
            difficulty: "easy",
            promptSeed: serverSeed,
            issuedAt: Date.now(),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/singleplayer/begin") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        expect(body.token).toBe("signed-token-abc");
        return new Response(
          JSON.stringify({ beginToken: "signed-begin-abc" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/singleplayer/finish") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        expect(body.token).toBe("signed-token-abc");
        expect(body.beginToken).toBe("signed-begin-abc");
        expect(body.correctChars).toBe(serverPrompt.text.length);
        expect(body.totalTypedChars).toBe(serverPrompt.text.length);
        return new Response(
          JSON.stringify({
            settled: true,
            alreadySettled: false,
            matchId: sessionId,
            isNewPersonalBest: true,
            isRanked: true,
            flagged: false,
            flagReason: null,
            wpmTenths: 950,
            grossWpmTenths: 950,
            accuracyBps: 10_000,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    render(
      <PreferencesProvider>
        <TypingArena initialSeed={12345} />
      </PreferencesProvider>,
    );

    const arena = screen.getByTestId("typing-arena");

    // Wait for server-issued prompt words to mount
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/singleplayer/start",
        expect.objectContaining({ method: "POST" }),
      );
      const renderedWords = Array.from(
        arena.querySelectorAll("[data-word-index]"),
      ).map((el) => el.textContent);
      expect(renderedWords.join(" ")).toBe(serverPrompt.text);
    });

    // Type the entire server-issued prompt cleanly
    const input = screen.getByLabelText(/typing sprint input/i);
    for (let i = 0; i < serverPrompt.text.length; i += 1) {
      fireEvent.keyDown(input, { key: serverPrompt.text[i]! });
    }

    await waitFor(() => {
      expect(screen.getByTestId("settlement-status")).toHaveTextContent(
        "New Personal Best!",
      );
    });

    expect(screen.getByTestId("sprint-summary")).not.toHaveTextContent(
      /Sign in to save your Personal Best/i,
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/singleplayer/finish",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("signed-in keystrokes before session load are ignored, then accepted", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-gated",
        email: "gated@example.com",
        displayName: "GatedUser",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    const serverSeed = 246810;
    const serverPrompt = generatePrompt("easy", serverSeed);
    const sessionId = "22222222-2222-4222-8222-222222222222";

    let resolveStart!: (res: Response) => void;
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((input) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        if (url === "/api/preferences") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                visualSettings: {
                  theme: "obsidian",
                  fontFamily: "jetbrains-mono",
                  fontSize: "md",
                  caretStyle: "bar",
                  smoothCaret: true,
                  showLiveWpm: true,
                  showLiveAccuracy: true,
                  soundEnabled: false,
                },
                activeLayout: {
                  presetId: "minimal",
                  raceTrackPosition: "hidden",
                  typingBoxWidth: "standard",
                  sparklinePosition: "bottom",
                  rivalDisplay: "inline-cursors",
                  hudDensity: "compact",
                },
                displayName: "GatedUser",
                plan: "free",
                role: "user",
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
          );
        }
        if (url === "/api/singleplayer/start") {
          return new Promise<Response>((resolve) => {
            resolveStart = resolve;
          });
        }
        if (url === "/api/singleplayer/begin") {
          return Promise.resolve(
            new Response(JSON.stringify({ beginToken: "begin-token-gated" }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
          );
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      });

    render(
      <PreferencesProvider>
        <TypingArena initialSeed={12345} />
      </PreferencesProvider>,
    );

    const arena = screen.getByTestId("typing-arena");
    const input = screen.getByLabelText(/typing sprint input/i);

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/singleplayer/start",
        expect.objectContaining({ method: "POST" }),
      );
    });

    expect(screen.getByText("Preparing ranked sprint…")).toBeInTheDocument();

    // Keystrokes while start session is still loading must be ignored
    fireEvent.keyDown(input, { key: "a" });
    fireEvent.keyDown(input, { key: "b" });
    fireEvent.change(input, { target: { value: "\u200Bc" } });

    expect(arena).toHaveAttribute("data-status", "idle");
    expect(arena.querySelectorAll('[data-char-state="correct"]')).toHaveLength(0);
    expect(arena.querySelectorAll('[data-char-state="error"]')).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalledWith(
      "/api/singleplayer/begin",
      expect.anything(),
    );

    await act(async () => {
      resolveStart(
        new Response(
          JSON.stringify({
            token: "signed-token-gated",
            sessionId,
            difficulty: "easy",
            promptSeed: serverSeed,
            issuedAt: Date.now(),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    });

    await waitFor(() => {
      expect(
        screen.queryByText("Preparing ranked sprint…"),
      ).not.toBeInTheDocument();
      const renderedWords = Array.from(
        arena.querySelectorAll("[data-word-index]"),
      ).map((el) => el.textContent);
      expect(renderedWords.join(" ")).toBe(serverPrompt.text);
    });

    fireEvent.keyDown(input, { key: serverPrompt.words[0]![0]! });
    expect(arena).toHaveAttribute("data-status", "running");
    expect(
      arena.querySelector('[data-word-index="0"] [data-char-index="0"]'),
    ).toHaveAttribute("data-char-state", "correct");
  });

  it("begin is called once on first keystroke and beginToken sent on finish", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-begin-flow",
        email: "begin@example.com",
        displayName: "BeginUser",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    const serverSeed = 36912;
    const serverPrompt = generatePrompt("easy", serverSeed);
    const sessionId = "33333333-3333-4333-8333-333333333333";

    let resolveBegin!: (res: Response) => void;
    let beginCallCount = 0;
    let finishPayload: Record<string, unknown> | null = null;

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        if (url === "/api/preferences") {
          return new Response(
            JSON.stringify({
              visualSettings: {
                theme: "obsidian",
                fontFamily: "jetbrains-mono",
                fontSize: "md",
                caretStyle: "bar",
                smoothCaret: true,
                showLiveWpm: true,
                showLiveAccuracy: true,
                soundEnabled: false,
              },
              activeLayout: {
                presetId: "minimal",
                raceTrackPosition: "hidden",
                typingBoxWidth: "standard",
                sparklinePosition: "bottom",
                rivalDisplay: "inline-cursors",
                hudDensity: "compact",
              },
              displayName: "BeginUser",
              plan: "free",
              role: "user",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "/api/singleplayer/start") {
          return new Response(
            JSON.stringify({
              token: "signed-token-begin-test",
              sessionId,
              difficulty: "easy",
              promptSeed: serverSeed,
              issuedAt: Date.now(),
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "/api/singleplayer/begin") {
          beginCallCount += 1;
          expect(JSON.parse(String(init?.body ?? "{}"))).toEqual({
            token: "signed-token-begin-test",
          });
          return await new Promise<Response>((resolve) => {
            resolveBegin = resolve;
          });
        }
        if (url === "/api/singleplayer/finish") {
          finishPayload = JSON.parse(String(init?.body ?? "{}")) as Record<
            string,
            unknown
          >;
          return new Response(
            JSON.stringify({
              settled: true,
              alreadySettled: false,
              matchId: sessionId,
              isNewPersonalBest: false,
              isRanked: true,
              flagged: false,
              flagReason: null,
              wpmTenths: 880,
              grossWpmTenths: 880,
              accuracyBps: 10_000,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      });

    render(
      <PreferencesProvider>
        <TypingArena initialSeed={12345} />
      </PreferencesProvider>,
    );

    const arena = screen.getByTestId("typing-arena");
    await waitFor(() => {
      const renderedWords = Array.from(
        arena.querySelectorAll("[data-word-index]"),
      ).map((el) => el.textContent);
      expect(renderedWords.join(" ")).toBe(serverPrompt.text);
    });

    const input = screen.getByLabelText(/typing sprint input/i);
    // First keystroke triggers POST /api/singleplayer/begin
    fireEvent.keyDown(input, { key: serverPrompt.text[0]! });
    expect(beginCallCount).toBe(1);

    // Remaining keystrokes do NOT trigger begin again; finish waits for begin promise
    for (let i = 1; i < serverPrompt.text.length; i += 1) {
      fireEvent.keyDown(input, { key: serverPrompt.text[i]! });
    }
    expect(beginCallCount).toBe(1);
    expect(arena).toHaveAttribute("data-status", "finished");
    expect(screen.getByTestId("settlement-status")).toHaveTextContent(
      /saving sprint/i,
    );
    expect(fetchSpy).not.toHaveBeenCalledWith(
      "/api/singleplayer/finish",
      expect.anything(),
    );

    await act(async () => {
      resolveBegin(
        new Response(JSON.stringify({ beginToken: "signed-begin-token-999" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    });

    await waitFor(() => {
      expect(screen.getByTestId("settlement-status")).toHaveTextContent(
        "Saved to Profile",
      );
    });
    expect(finishPayload).toMatchObject({
      token: "signed-token-begin-test",
      beginToken: "signed-begin-token-999",
    });
  });

  it("allows unranked typing with a clear notice when /api/singleplayer/start fails, without calling begin or finish", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-start-fail",
        email: "fail@example.com",
        displayName: "FailUser",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    const fallbackSeed = 44556;
    const fallbackPrompt = generatePrompt("easy", fallbackSeed);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        if (url === "/api/preferences") {
          return new Response(
            JSON.stringify({
              visualSettings: {
                theme: "obsidian",
                fontFamily: "jetbrains-mono",
                fontSize: "md",
                caretStyle: "bar",
                smoothCaret: true,
                showLiveWpm: true,
                showLiveAccuracy: true,
                soundEnabled: false,
              },
              activeLayout: {
                presetId: "minimal",
                raceTrackPosition: "hidden",
                typingBoxWidth: "standard",
                sparklinePosition: "bottom",
                rivalDisplay: "inline-cursors",
                hudDensity: "compact",
              },
              displayName: "FailUser",
              plan: "free",
              role: "user",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "/api/singleplayer/start") {
          return new Response(JSON.stringify({ error: "SIGNING_NOT_CONFIGURED" }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          });
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      });

    render(
      <PreferencesProvider>
        <TypingArena initialSeed={fallbackSeed} />
      </PreferencesProvider>,
    );

    expect(
      await screen.findByText(/unranked.*local only/i),
    ).toBeInTheDocument();

    const input = screen.getByLabelText(/typing sprint input/i);
    for (let i = 0; i < fallbackPrompt.text.length; i += 1) {
      fireEvent.keyDown(input, { key: fallbackPrompt.text[i]! });
    }

    expect(screen.getByTestId("typing-arena")).toHaveAttribute(
      "data-status",
      "finished",
    );
    expect(fetchSpy).not.toHaveBeenCalledWith(
      "/api/singleplayer/begin",
      expect.anything(),
    );
    expect(fetchSpy).not.toHaveBeenCalledWith(
      "/api/singleplayer/finish",
      expect.anything(),
    );
    expect(screen.getByTestId("settlement-status")).toHaveTextContent(
      /unranked/i,
    );
  });

  it("shows settlement error banner without calling /finish when /api/singleplayer/begin fails", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-begin-fail",
        email: "beginfail@example.com",
        displayName: "BeginFailUser",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    const serverSeed = 66778;
    const serverPrompt = generatePrompt("easy", serverSeed);
    const sessionId = "44444444-4444-4444-8444-444444444444";

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        if (url === "/api/preferences") {
          return new Response(
            JSON.stringify({
              visualSettings: {
                theme: "obsidian",
                fontFamily: "jetbrains-mono",
                fontSize: "md",
                caretStyle: "bar",
                smoothCaret: true,
                showLiveWpm: true,
                showLiveAccuracy: true,
                soundEnabled: false,
              },
              activeLayout: {
                presetId: "minimal",
                raceTrackPosition: "hidden",
                typingBoxWidth: "standard",
                sparklinePosition: "bottom",
                rivalDisplay: "inline-cursors",
                hudDensity: "compact",
              },
              displayName: "BeginFailUser",
              plan: "free",
              role: "user",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "/api/singleplayer/start") {
          return new Response(
            JSON.stringify({
              token: "signed-token-begin-fail",
              sessionId,
              difficulty: "easy",
              promptSeed: serverSeed,
              issuedAt: Date.now(),
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "/api/singleplayer/begin") {
          return new Response(JSON.stringify({ error: "TOKEN_EXPIRED" }), {
            status: 400,
            headers: { "Content-Type": "application/json" },
          });
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      });

    render(
      <PreferencesProvider>
        <TypingArena initialSeed={12345} />
      </PreferencesProvider>,
    );

    const arena = screen.getByTestId("typing-arena");
    await waitFor(() => {
      const renderedWords = Array.from(
        arena.querySelectorAll("[data-word-index]"),
      ).map((el) => el.textContent);
      expect(renderedWords.join(" ")).toBe(serverPrompt.text);
    });

    const input = screen.getByLabelText(/typing sprint input/i);
    for (let i = 0; i < serverPrompt.text.length; i += 1) {
      fireEvent.keyDown(input, { key: serverPrompt.text[i]! });
    }

    await waitFor(() => {
      expect(screen.getByTestId("settlement-status")).toHaveTextContent(
        /could not save sprint/i,
      );
    });
    expect(fetchSpy).not.toHaveBeenCalledWith(
      "/api/singleplayer/finish",
      expect.anything(),
    );
  });

  it("refreshes start token older than 23 hours before accepting keystrokes", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-stale-token",
        email: "stale@example.com",
        displayName: "StaleUser",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    const staleSeed = 11223;
    const freshSeed = 33445;
    const freshPrompt = generatePrompt("easy", freshSeed);
    const staleIssuedAt = Date.now() - 23 * 60 * 60 * 1000 - 10_000;
    let startCallCount = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      if (url === "/api/preferences") {
        return new Response(
          JSON.stringify({
            visualSettings: {
              theme: "obsidian",
              fontFamily: "jetbrains-mono",
              fontSize: "md",
              caretStyle: "bar",
              smoothCaret: true,
              showLiveWpm: true,
              showLiveAccuracy: true,
              soundEnabled: false,
            },
            activeLayout: {
              presetId: "minimal",
              raceTrackPosition: "hidden",
              typingBoxWidth: "standard",
              sparklinePosition: "bottom",
              rivalDisplay: "inline-cursors",
              hudDensity: "compact",
            },
            displayName: "StaleUser",
            plan: "free",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/singleplayer/start") {
        startCallCount += 1;
        if (startCallCount === 1) {
          return new Response(
            JSON.stringify({
              token: "stale-token-1",
              sessionId: "55555555-5555-4555-8555-555555555555",
              difficulty: "easy",
              promptSeed: staleSeed,
              issuedAt: staleIssuedAt,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            token: "fresh-token-2",
            sessionId: "66666666-6666-4666-8666-666666666666",
            difficulty: "easy",
            promptSeed: freshSeed,
            issuedAt: Date.now(),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/singleplayer/begin") {
        expect(JSON.parse(String(init?.body ?? "{}"))).toEqual({
          token: "fresh-token-2",
        });
        return new Response(
          JSON.stringify({ beginToken: "fresh-begin-token" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    render(
      <PreferencesProvider>
        <TypingArena initialSeed={12345} />
      </PreferencesProvider>,
    );

    const arena = screen.getByTestId("typing-arena");
    const stalePrompt = generatePrompt("easy", staleSeed);
    await waitFor(() => {
      const renderedWords = Array.from(
        arena.querySelectorAll("[data-word-index]"),
      ).map((el) => el.textContent);
      expect(renderedWords.join(" ")).toBe(stalePrompt.text);
    });

    const input = screen.getByLabelText(/typing sprint input/i);
    // First keystroke sees >23h stale token: must ignore keystroke and re-fetch
    fireEvent.keyDown(input, { key: stalePrompt.words[0]![0]! });
    expect(arena).toHaveAttribute("data-status", "idle");

    await waitFor(() => {
      expect(startCallCount).toBe(2);
      const renderedWords = Array.from(
        arena.querySelectorAll("[data-word-index]"),
      ).map((el) => el.textContent);
      expect(renderedWords.join(" ")).toBe(freshPrompt.text);
    });

    fireEvent.keyDown(input, { key: freshPrompt.words[0]![0]! });
    expect(arena).toHaveAttribute("data-status", "running");
  });

  it("uses refs in commitKeystroke so rapid difficulty switch + immediate typing before React re-render still calls begin and finish cleanly", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-rapid-switch",
        email: "rapid@example.com",
        displayName: "RapidUser",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    const easySeed = 11111;
    const mediumSeed = 88888;
    const easyPrompt = generatePrompt("easy", easySeed);
    const mediumPrompt = generatePrompt("medium", mediumSeed);

    let startCallCount = 0;
    let resolveMediumStart!: (res: Response) => void;
    let beginTokenSent: string | null = null;
    let finishPayload: Record<string, unknown> | null = null;

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((input, init) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        if (url === "/api/preferences") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                visualSettings: {
                  theme: "obsidian",
                  fontFamily: "jetbrains-mono",
                  fontSize: "md",
                  caretStyle: "bar",
                  smoothCaret: true,
                  showLiveWpm: true,
                  showLiveAccuracy: true,
                  soundEnabled: false,
                },
                activeLayout: {
                  presetId: "minimal",
                  raceTrackPosition: "hidden",
                  typingBoxWidth: "standard",
                  sparklinePosition: "bottom",
                  rivalDisplay: "inline-cursors",
                  hudDensity: "compact",
                },
                displayName: "RapidUser",
                plan: "free",
                role: "user",
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
          );
        }
        if (url === "/api/singleplayer/start") {
          startCallCount += 1;
          if (startCallCount === 1) {
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  token: "easy-token-1",
                  sessionId: "77777777-7777-4777-8777-777777777777",
                  difficulty: "easy",
                  promptSeed: easySeed,
                  issuedAt: Date.now(),
                }),
                { status: 200, headers: { "Content-Type": "application/json" } },
              ),
            );
          }
          return new Promise<Response>((resolve) => {
            resolveMediumStart = resolve;
          });
        }
        if (url === "/api/singleplayer/begin") {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            token?: string;
          };
          beginTokenSent = body.token ?? null;
          return Promise.resolve(
            new Response(
              JSON.stringify({ beginToken: "medium-begin-token-1" }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
          );
        }
        if (url === "/api/singleplayer/finish") {
          finishPayload = JSON.parse(String(init?.body ?? "{}")) as Record<
            string,
            unknown
          >;
          return Promise.resolve(
            new Response(
              JSON.stringify({
                settled: true,
                alreadySettled: false,
                matchId: "88888888-8888-4888-8888-888888888888",
                isNewPersonalBest: false,
                isRanked: true,
                flagged: false,
                flagReason: null,
                wpmTenths: 900,
                grossWpmTenths: 900,
                accuracyBps: 10_000,
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
          );
        }
        return Promise.reject(new Error(`Unexpected fetch URL: ${url}`));
      });

    render(
      <PreferencesProvider>
        <TypingArena initialSeed={12345} />
      </PreferencesProvider>,
    );

    const arena = screen.getByTestId("typing-arena");
    await waitFor(() => {
      const renderedWords = Array.from(
        arena.querySelectorAll("[data-word-index]"),
      ).map((el) => el.textContent);
      expect(renderedWords.join(" ")).toBe(easyPrompt.text);
    });

    // Switch difficulty to Medium while start request stays pending.
    fireEvent.click(screen.getByRole("button", { name: /^medium$/i }));
    await waitFor(() => {
      expect(startCallCount).toBe(2);
    });
    expect(screen.getByText("Preparing ranked sprint…")).toBeInTheDocument();

    const input = screen.getByLabelText(/typing sprint input/i);

    // Resolve /api/singleplayer/start and flush only its async microtasks (before
    // React's scheduled render commits a fresh onKeyDown/commitKeystroke closure),
    // then immediately fire the first keydown while React still holds the pre-commit handler.
    resolveMediumStart(
      new Response(
        JSON.stringify({
          token: "medium-token-2",
          sessionId: "88888888-8888-4888-8888-888888888888",
          difficulty: "medium",
          promptSeed: mediumSeed,
          issuedAt: Date.now(),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve();
    }

    // Confirm React has not yet committed the new render, so the existing onKeyDown closure runs.
    expect(screen.getByText("Preparing ranked sprint…")).toBeInTheDocument();

    fireEvent.keyDown(input, { key: mediumPrompt.text[0]! });

    expect(beginTokenSent).toBe("medium-token-2");
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/singleplayer/begin",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ token: "medium-token-2" }),
      }),
    );

    // Complete the remaining Medium prompt characters and verify settlement succeeds.
    for (let i = 1; i < mediumPrompt.text.length; i += 1) {
      fireEvent.keyDown(input, { key: mediumPrompt.text[i]! });
    }

    await waitFor(() => {
      expect(screen.getByTestId("settlement-status")).toHaveTextContent(
        "Saved to Profile",
      );
    });
    expect(finishPayload).toMatchObject({
      token: "medium-token-2",
      beginToken: "medium-begin-token-1",
    });
  });
});
