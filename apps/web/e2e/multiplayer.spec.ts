import { expect, test, type Page } from "@playwright/test";

const REALTIME_BASE_URL =
  process.env.NEXT_PUBLIC_REALTIME_URL?.trim() || "http://127.0.0.1:8787";
const ROOM_URL_RE = /\/room\/([ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6})$/;

interface PageErrorTracker {
  pageErrors: Error[];
  cspViolations: string[];
}

function attachErrorListeners(page: Page): PageErrorTracker {
  const tracker: PageErrorTracker = {
    pageErrors: [],
    cspViolations: [],
  };

  page.on("pageerror", (error) => {
    tracker.pageErrors.push(error);
  });

  page.on("console", (msg) => {
    if (
      msg.type() === "error" &&
      /content security policy|refused to (?:connect|load|execute)/i.test(
        msg.text(),
      )
    ) {
      tracker.cspViolations.push(msg.text());
    }
  });

  return tracker;
}

function assertZeroErrors(tracker: PageErrorTracker, label: string): void {
  expect(
    tracker.pageErrors,
    `Expected zero uncaught pageerrors (${label})`,
  ).toEqual([]);
  expect(
    tracker.cspViolations,
    `Expected zero CSP console violations (${label})`,
  ).toEqual([]);
}

async function fetchPublicRoomCodes(page: Page): Promise<string[]> {
  const response = await page.request.get(`${REALTIME_BASE_URL}/public/rooms`);
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as {
    rooms: Array<{ roomCode: string }>;
  };
  return body.rooms.map((room) => room.roomCode);
}

async function readPromptWords(page: Page): Promise<string[]> {
  const prompt = page.getByLabel("Typing prompt");
  await expect(prompt).toBeVisible();
  const words = (
    await prompt.locator("[data-word-index]").allTextContents()
  ).map((word) => word.trim());
  expect(words.length).toBeGreaterThan(0);
  return words;
}

async function typePromptWordByWord(
  page: Page,
  words: readonly string[],
): Promise<void> {
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i]!;
    await page.keyboard.type(word, { delay: 3 });
    if (i < words.length - 1) {
      await page.keyboard.press("Space");
    }
  }
}

test.describe("Realtime multiplayer E2E suite", () => {
  test("1. Two-context private room race with Strict Word Lock, podium & rematch", async ({
    browser,
  }) => {
    test.setTimeout(60_000);

    const contextA = await browser.newContext();
    const contextB = await browser.newContext();

    try {
      const pageA = await contextA.newPage();
      const pageB = await contextB.newPage();
      const trackerA = attachErrorListeners(pageA);
      const trackerB = attachErrorListeners(pageB);

      // Context A creates a private Easy room.
      await pageA.goto("/multiplayer");
      await pageA
        .getByRole("group", { name: "Difficulty" })
        .getByRole("button", { name: /Easy/i })
        .click();
      await pageA.getByRole("button", { name: "Create Private Room" }).click();

      await expect(pageA).toHaveURL(ROOM_URL_RE, { timeout: 15_000 });
      const roomCodeMatch = ROOM_URL_RE.exec(new URL(pageA.url()).pathname);
      expect(roomCodeMatch).not.toBeNull();
      const roomCode = roomCodeMatch![1]!;

      const lobbyA = pageA.getByTestId("room-lobby-panel");
      await expect(lobbyA).toBeVisible();
      await expect(lobbyA).toContainText(roomCode);
      await expect(lobbyA).toContainText("1 / 4");

      // Context B joins the private room via room code form.
      await pageB.goto("/multiplayer");
      await pageB.getByLabel("Room code").fill(roomCode);
      await pageB.getByRole("button", { name: "Join Room" }).click();

      await expect(pageB).toHaveURL(new RegExp(`/room/${roomCode}$`), {
        timeout: 15_000,
      });

      const lobbyB = pageB.getByTestId("room-lobby-panel");
      await expect(lobbyB).toBeVisible();
      await expect(lobbyB).toContainText("2 / 4");
      await expect(lobbyA).toContainText("2 / 4");

      // Context A navigates away to /leaderboard while keeping the room connected via nav-room-tab.
      const navA = pageA.getByRole("navigation", { name: "Primary navigation" });
      await navA.getByRole("link", { name: "Leaderboard" }).click();
      await expect(pageA).toHaveURL(/\/leaderboard$/);
      await expect(
        pageA.getByRole("heading", { name: "Global Leaderboard", exact: true }),
      ).toBeVisible();
      await expect(pageA.getByTestId("active-room-host")).toBeHidden();

      const roomTabA = pageA.getByTestId("nav-room-tab");
      await expect(roomTabA).toBeVisible();
      await expect(roomTabA).toContainText(`Room ${roomCode}`);
      await expect(roomTabA).toContainText("Lobby");

      await roomTabA.click();
      await expect(pageA).toHaveURL(new RegExp(`/room/${roomCode}$`));
      await expect(lobbyA).toBeVisible();
      await expect(lobbyA).toContainText(roomCode);
      await expect(lobbyA).toContainText("2 / 4");

      // Clicking Solo opens the leave-confirm dialog; "Stay in room" keeps Context A in the room.
      await navA.getByRole("link", { name: "Solo" }).click();
      const leaveDialogA = pageA.getByRole("alertdialog");
      await expect(leaveDialogA).toBeVisible();
      await expect(leaveDialogA).toContainText(`Leave room ${roomCode}?`);
      await leaveDialogA.getByRole("button", { name: "Stay in room" }).click();
      await expect(leaveDialogA).toBeHidden();
      await expect(pageA).toHaveURL(new RegExp(`/room/${roomCode}$`));
      await expect(lobbyA).toBeVisible();

      // Host (Context A) starts the match; both transition through countdown (overlay + blur + GO!) into racing.
      await lobbyA.getByRole("button", { name: "Start Match" }).click();

      const arenaA = pageA.getByTestId("multiplayer-arena");
      const arenaB = pageB.getByTestId("multiplayer-arena");
      await Promise.all([
        expect(pageA.getByTestId("race-countdown")).toBeVisible({
          timeout: 5_000,
        }),
        expect(arenaA.locator('[data-blurred="true"]')).toBeVisible({
          timeout: 5_000,
        }),
      ]);

      await expect(arenaA).toHaveAttribute("data-room-status", "racing", {
        timeout: 15_000,
      });
      await expect(pageA.getByTestId("race-go")).toBeVisible({
        timeout: 5_000,
      });
      await expect(arenaA.locator('[data-blurred="true"]')).toHaveCount(0);
      await expect(arenaB).toHaveAttribute("data-room-status", "racing", {
        timeout: 15_000,
      });

      const promptA = pageA.getByLabel("Typing prompt");
      const inputA = pageA.getByLabel("Typing sprint input");
      const wordsA = await readPromptWords(pageA);
      await expect(inputA).toBeEnabled();
      await promptA.click();
      await expect(inputA).toBeFocused();

      // Deliberate typo + Space: Strict Word Lock must block advancing from word 0.
      const firstWord = wordsA[0]!;
      const wrongChar = firstWord[0] === "z" ? "x" : "z";
      await pageA.keyboard.type(wrongChar);
      await expect(
        promptA.locator('[data-word-index="0"] [data-char-index="0"]'),
      ).toHaveAttribute("data-char-state", "error");

      await pageA.keyboard.press("Space");
      await expect(promptA.locator('[data-word-index="0"]')).toHaveAttribute(
        "data-word-state",
        "active",
      );
      await expect(promptA.locator('[data-word-index="1"]')).toHaveAttribute(
        "data-word-state",
        "pending",
      );

      // Clear typo with Backspace, then type the full prompt word-by-word to finish first.
      await pageA.keyboard.press("Backspace");
      await expect(
        promptA.locator('[data-word-index="0"] [data-char-index="0"]'),
      ).toHaveAttribute("data-char-state", "pending");

      await typePromptWordByWord(pageA, wordsA);
      await expect(pageA.getByText(/Sprint finished · #1/)).toBeVisible({
        timeout: 10_000,
      });

      // Context B sees Context A's inline rival cursor and types the identical prompt to finish second.
      const promptB = pageB.getByLabel("Typing prompt");
      await expect(promptB.locator("[data-rival-cursor]")).toHaveCount(1, {
        timeout: 10_000,
      });
      const inputB = pageB.getByLabel("Typing sprint input");
      const wordsB = await readPromptWords(pageB);
      expect(wordsB).toEqual(wordsA);

      await expect(inputB).toBeEnabled();
      await promptB.click();
      await expect(inputB).toBeFocused();
      await typePromptWordByWord(pageB, wordsB);

      // Both contexts transition to finished podium with 1st and 2nd placements.
      const podiumA = pageA.getByTestId("multiplayer-podium");
      const podiumB = pageB.getByTestId("multiplayer-podium");
      await expect(arenaA).toHaveAttribute("data-room-status", "finished", {
        timeout: 10_000,
      });
      await expect(arenaB).toHaveAttribute("data-room-status", "finished", {
        timeout: 10_000,
      });
      await expect(podiumA).toBeVisible();
      await expect(podiumB).toBeVisible();

      const rowsA = podiumA.locator("tbody tr");
      await expect(rowsA).toHaveCount(2);
      await expect(rowsA.nth(0)).toContainText("1st");
      await expect(rowsA.nth(0)).toContainText("You");
      await expect(rowsA.nth(1)).toContainText("2nd");

      const rowsB = podiumB.locator("tbody tr");
      await expect(rowsB).toHaveCount(2);
      await expect(rowsB.nth(0)).toContainText("1st");
      await expect(rowsB.nth(1)).toContainText("2nd");
      await expect(rowsB.nth(1)).toContainText("You");

      // Host triggers Rematch and both contexts return to waiting lobby.
      await expect(
        podiumB.getByText(/Waiting for the host to start a rematch/i),
      ).toBeVisible();
      await podiumA.getByRole("button", { name: "Rematch" }).click();

      await expect(arenaA).toHaveAttribute("data-room-status", "waiting", {
        timeout: 10_000,
      });
      await expect(arenaB).toHaveAttribute("data-room-status", "waiting", {
        timeout: 10_000,
      });
      await expect(pageA.getByTestId("room-lobby-panel")).toContainText("2 / 4");
      await expect(pageB.getByTestId("room-lobby-panel")).toContainText("2 / 4");

      assertZeroErrors(trackerA, "Context A");
      assertZeroErrors(trackerB, "Context B");
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });

  test("2. Solo Pacer Bot demo delists public room and completes on podium", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const tracker = attachErrorListeners(page);

    // Enable the free Arena layout preset so the live RaceTrack renders above the prompt.
    await page.goto("/settings");
    await page
      .getByRole("group", { name: "Built-in presets" })
      .getByRole("button", { name: /Arena/i })
      .click();
    await expect(page.getByTestId("layout-wireframe-preview")).toHaveAttribute(
      "data-preview-preset",
      "arena",
    );

    await page.goto("/multiplayer");
    await page
      .getByRole("group", { name: "Difficulty" })
      .getByRole("button", { name: /Easy/i })
      .click();
    await page.getByRole("button", { name: "Quick Play" }).click();

    await expect(page).toHaveURL(ROOM_URL_RE, { timeout: 15_000 });
    const roomCodeMatch = ROOM_URL_RE.exec(new URL(page.url()).pathname);
    expect(roomCodeMatch).not.toBeNull();
    const roomCode = roomCodeMatch![1]!;

    const lobby = page.getByTestId("room-lobby-panel");
    await expect(lobby).toBeVisible();
    await expect(lobby).toContainText("Public Room");
    await expect(lobby).toContainText("1 / 4");

    // Verify the waiting public room is initially listed in LobbyDirectoryDO.
    expect(await fetchPublicRoomCodes(page)).toContain(roomCode);

    // Select 110 WPM speed and launch solo Pacer Bot race.
    await lobby
      .getByRole("group", { name: "Pacer Bot speed" })
      .getByRole("button", { name: "110 WPM" })
      .click();
    await lobby.getByRole("button", { name: "Race vs. Pacer Bot" }).click();

    const arena = page.getByTestId("multiplayer-arena");
    await expect(arena).toHaveAttribute("data-room-status", "racing", {
      timeout: 15_000,
    });

    // Verify converting to a solo Pacer Bot match delisted the room from /public/rooms.
    expect(await fetchPublicRoomCodes(page)).not.toContain(roomCode);

    // Verify Pacer Bot is active on the track and making progress.
    const raceTrack = page.getByTestId("race-track");
    await expect(raceTrack).toBeVisible();
    await expect(raceTrack).toContainText("2 / 4");
    await expect(raceTrack).toContainText("Pacer Bot (110 WPM)");
    const botLane = raceTrack.locator('[data-racer-id="bot:pacer"]');
    await expect(botLane).toBeVisible();

    const words = await readPromptWords(page);
    const prompt = page.getByLabel("Typing prompt");
    const input = page.getByLabel("Typing sprint input");
    await expect(input).toBeEnabled();
    await prompt.click();
    await expect(input).toBeFocused();

    await typePromptWordByWord(page, words);

    await expect(
      botLane.locator('[role="progressbar"]'),
    ).not.toHaveAttribute("aria-valuenow", "0", { timeout: 5_000 });

    const podium = page.getByTestId("multiplayer-podium");
    await expect(podium).toBeVisible({ timeout: 35_000 });
    await expect(arena).toHaveAttribute("data-room-status", "finished");
    await expect(podium).toContainText("Unranked Match");
    await expect(podium).toContainText("Pacer Bot (110 WPM)");
    await expect(podium).toContainText("1st");
    await expect(podium).toContainText("2nd");

    assertZeroErrors(tracker, "Solo Pacer Bot");
  });
});
