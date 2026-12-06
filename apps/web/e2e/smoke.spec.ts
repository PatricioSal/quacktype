import { expect, test } from "@playwright/test";

test.describe("Production no-DB E2E smoke suite", () => {
  let pageErrors: Error[] = [];

  test.beforeEach(({ page }) => {
    pageErrors = [];
    page.on("pageerror", (error) => {
      pageErrors.push(error);
    });
  });

  test.afterEach(() => {
    expect(pageErrors, "Expected zero uncaught pageerror events").toEqual([]);
  });

  test("1. Guest Solo Sprint & Restart (/)", async ({ page }) => {
    await page.goto("/");

    const arena = page.getByTestId("typing-arena");
    const prompt = page.getByLabel("Typing prompt");
    const typingInput = page.getByLabel("Typing sprint input");

    await expect(arena).toBeVisible();
    await expect(prompt).toBeVisible();
    await expect(arena).toHaveAttribute("data-status", "idle");
    await expect(arena).toHaveAttribute("data-difficulty", "easy");

    const firstWordLocator = prompt.locator('[data-word-index="0"]');
    const secondWordLocator = prompt.locator('[data-word-index="1"]');
    await expect(firstWordLocator).toHaveAttribute("data-word-state", "active");

    const firstWord = (await firstWordLocator.textContent())?.trim() ?? "";
    expect(firstWord.length).toBeGreaterThan(0);

    // Focus the prompt and type the first word followed by a space.
    await prompt.click();
    await expect(typingInput).toBeFocused();
    await page.keyboard.type(`${firstWord} `);

    await expect(arena).toHaveAttribute("data-status", "running");
    await expect(firstWordLocator).toHaveAttribute(
      "data-word-state",
      "completed",
    );
    await expect(secondWordLocator).toHaveAttribute(
      "data-word-state",
      "active",
    );

    // Verify paste is blocked and does not insert pasted text into the active word.
    await typingInput.evaluate((element) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.setData("text/plain", "pasted cheat text");
      const pasteEvent = new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: dataTransfer,
      });
      element.dispatchEvent(pasteEvent);
    });

    await expect(arena).toHaveAttribute("data-paste-blocked-count", "1");
    await expect(page.getByText("Paste disabled for fair play")).toBeVisible();
    await expect(
      secondWordLocator.locator('[data-char-state="correct"]'),
    ).toHaveCount(0);
    await expect(
      secondWordLocator.locator('[data-char-state="error"]'),
    ).toHaveCount(0);

    // Switch difficulty: Easy -> Medium -> Hard.
    const difficultyGroup = page.getByRole("group", { name: "Difficulty" });
    const mediumButton = difficultyGroup.getByRole("button", {
      name: "Medium",
    });
    const hardButton = difficultyGroup.getByRole("button", { name: "Hard" });

    await mediumButton.click();
    await expect(mediumButton).toHaveAttribute("aria-pressed", "true");
    await expect(arena).toHaveAttribute("data-difficulty", "medium");
    await expect(arena).toHaveAttribute("data-status", "idle");

    await hardButton.click();
    await expect(hardButton).toHaveAttribute("aria-pressed", "true");
    await expect(arena).toHaveAttribute("data-difficulty", "hard");
    await expect(arena).toHaveAttribute("data-status", "idle");

    // Start typing on Hard, then restart via Tab + Enter.
    const hardFirstWord =
      (await prompt.locator('[data-word-index="0"]').textContent())?.trim() ??
      "";
    expect(hardFirstWord.length).toBeGreaterThan(0);

    await prompt.click();
    await expect(typingInput).toBeFocused();
    await page.keyboard.type(hardFirstWord.slice(0, 1));
    await expect(arena).toHaveAttribute("data-status", "running");

    await page.keyboard.press("Tab");
    const restartButton = page.getByRole("button", { name: "Restart" });
    await expect(restartButton).toBeFocused();
    await page.keyboard.press("Enter");

    await expect(arena).toHaveAttribute("data-status", "idle");
    await expect(arena).toHaveAttribute("data-difficulty", "hard");
    await expect(prompt.locator('[data-word-index="0"]')).toHaveAttribute(
      "data-word-state",
      "active",
    );
    await expect(
      prompt.locator('[data-word-index="0"] [data-char-state="correct"]'),
    ).toHaveCount(0);
  });

  test("2. Settings Live Text Preview & Pro Layout Entitlement Modal (/settings)", async ({
    page,
  }) => {
    await page.goto("/settings");

    await expect(
      page.getByRole("heading", { name: "Settings & Layout" }),
    ).toBeVisible();

    // Switch theme to Nord, font to Fira Code, size to Large, caret to Underline.
    await page
      .getByRole("group", { name: "Theme" })
      .getByRole("button", { name: /Nord/i })
      .click();
    await page
      .getByRole("group", { name: "Font family" })
      .getByRole("button", { name: /Fira Code/i })
      .click();
    await page
      .getByRole("group", { name: "Font size" })
      .getByRole("button", { name: /Large/i })
      .click();
    await page
      .getByRole("group", { name: "Caret style" })
      .getByRole("button", { name: /Underline/i })
      .click();

    const textPreview = page.getByTestId("visual-text-preview");
    await expect(textPreview).toHaveAttribute("data-preview-theme", "nord");
    await expect(textPreview).toHaveAttribute("data-preview-font", "fira-code");
    await expect(textPreview).toHaveAttribute("data-preview-size", "lg");
    await expect(textPreview).toHaveAttribute(
      "data-preview-caret",
      "underline",
    );
    await expect(textPreview).toContainText("Nord");
    await expect(textPreview).toContainText("underline caret");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "nord");

    // Enter Pro Layout preview sandbox and modify custom layout controls.
    await page.getByRole("button", { name: "Preview Pro Layout" }).click();
    await expect(page.getByText(/Pro Preview Sandbox active/i)).toBeVisible();

    await page
      .getByRole("group", { name: "Race track position" })
      .getByRole("button", { name: "Right" })
      .click();
    await page
      .getByRole("group", { name: "Typing box width" })
      .getByRole("button", { name: "Wide" })
      .click();
    await page
      .getByRole("group", { name: "HUD density" })
      .getByRole("button", { name: "Detailed" })
      .click();

    const wireframe = page.getByTestId("layout-wireframe-preview");
    await expect(wireframe).toHaveAttribute("data-preview-race-track", "right");
    await expect(wireframe).toHaveAttribute("data-preview-box-width", "wide");
    await expect(wireframe).toHaveAttribute(
      "data-preview-hud-density",
      "detailed",
    );

    // Click Save Custom Layout and verify entitlement modal opens cleanly.
    await page.getByRole("button", { name: "Save Custom Layout" }).click();
    const modal = page.getByRole("dialog", {
      name: "Pro Layout — Coming Soon",
    });
    await expect(modal).toBeVisible();

    // Exit preview from modal and confirm sandbox closes cleanly.
    await modal.getByRole("button", { name: "Exit Preview" }).click();
    await expect(modal).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Preview Pro Layout" }),
    ).toBeVisible();
  });

  test("3. Global Leaderboard Graceful No-DB Mode (/leaderboard)", async ({
    page,
  }) => {
    await page.goto("/leaderboard");

    await expect(
      page.getByRole("region", { name: "Global leaderboard rankings" }),
    ).toBeVisible();
    await expect(
      page.getByText(/No ranked scores yet for Easy · Solo/i),
    ).toBeVisible();
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);

    // Guest sign-in CTA is rendered cleanly.
    const guestCta = page.getByRole("note");
    await expect(guestCta).toContainText(
      /Sign in with GitHub or Google to post your Personal Best/i,
    );
    await expect(
      guestCta.getByRole("button", { name: "GitHub" }),
    ).toBeVisible();
    await expect(
      guestCta.getByRole("button", { name: "Google" }),
    ).toBeVisible();

    // Switch Easy -> Hard and Solo -> Multiplayer.
    await page
      .getByRole("group", { name: "Difficulty filter" })
      .getByRole("button", { name: "Hard" })
      .click();
    await expect(
      page.getByText(/No ranked scores yet for Hard · Solo/i),
    ).toBeVisible();

    await page
      .getByRole("tablist", { name: "Mode filter" })
      .getByRole("tab", { name: "Multiplayer" })
      .click();
    await expect(
      page.getByText(/No ranked scores yet for Hard · Multiplayer/i),
    ).toBeVisible();
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Go to Solo Arena" }),
    ).toBeVisible();
  });

  test("4. Profile Guest Prompt (/profile)", async ({ page }) => {
    await page.goto("/profile");

    const guestPrompt = page.getByRole("region", {
      name: "Sign in to view profile",
    });
    await expect(guestPrompt).toBeVisible();
    await expect(
      guestPrompt.getByRole("heading", {
        name: "Sign in to unlock your Typing Profile",
      }),
    ).toBeVisible();
    await expect(
      guestPrompt.getByRole("button", { name: "Continue with GitHub" }),
    ).toBeVisible();
    await expect(
      guestPrompt.getByRole("button", { name: "Continue with Google" }),
    ).toBeVisible();

    const soloLink = guestPrompt.getByRole("link", { name: "Solo Arena" });
    await expect(soloLink).toBeVisible();
    await expect(soloLink).toHaveAttribute("href", "/");
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  });

  test("5. Footer Legal Links Navigate to /privacy and /terms", async ({
    page,
  }) => {
    await page.goto("/");

    const footer = page.getByRole("contentinfo");
    await expect(footer).toBeVisible();
    await expect(footer).toContainText(
      /Guest mode stores settings locally · Accounts for ages 13\+/i,
    );

    await footer.getByRole("link", { name: "Privacy Policy" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Privacy Policy" }),
    ).toBeVisible();

    await footer.getByRole("link", { name: "Terms of Service" }).click();
    await expect(page).toHaveURL(/\/terms$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Terms of Service" }),
    ).toBeVisible();
  });
});
