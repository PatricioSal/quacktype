import { expect, test } from "@playwright/test";

function parseCspDirectives(csp: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const part of csp.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [name, ...values] = trimmed.split(/\s+/);
    if (name) {
      map.set(name, values);
    }
  }
  return map;
}

test.describe("Production no-DB E2E smoke suite", () => {
  let pageErrors: Error[] = [];
  let cspViolations: string[] = [];

  test.beforeEach(({ page }) => {
    pageErrors = [];
    cspViolations = [];
    page.on("pageerror", (error) => {
      pageErrors.push(error);
    });
    page.on("console", (msg) => {
      if (
        msg.type() === "error" &&
        /content security policy|refused to (?:connect|load|execute)/i.test(
          msg.text(),
        )
      ) {
        cspViolations.push(msg.text());
      }
    });
  });

  test.afterEach(() => {
    expect(pageErrors, "Expected zero uncaught pageerror events").toEqual([]);
    expect(
      cspViolations,
      "Expected zero CSP console violations",
    ).toEqual([]);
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

  test("2. Settings Live Text Preview & Locked Pro Layout Controls (/settings)", async ({
    page,
  }) => {
    await page.goto("/settings");

    await expect(
      page.getByRole("heading", { name: "Settings", exact: true }),
    ).toBeVisible();

    // Cyber Duck is locked for guests and stays independent of theme changes.
    const cyberDuckBtn = page.locator('[data-duck-finish-option="cyber-duck"]');
    await expect(cyberDuckBtn).toBeDisabled();

    const goldDuckBtn = page.locator('[data-duck-finish-option="classic-gold"]');
    await goldDuckBtn.click();
    await expect(goldDuckBtn).toHaveAttribute("aria-pressed", "true");

    const headphonesBtn = page.locator(
      '[data-duck-accessory-option="headphones"]',
    );
    await headphonesBtn.click();
    await expect(headphonesBtn).toHaveAttribute("aria-pressed", "true");

    // Verify split dark/light preview backdrop fills container and accessory labels don't overflow.
    const splitMetrics = await page.evaluate(() => {
      const stage = document.querySelector('[data-testid="duck-split-preview"]');
      const backdrop = document.querySelector(
        '[data-testid="duck-split-backdrop"]',
      );
      const accessoryButtons = Array.from(
        document.querySelectorAll("[data-duck-accessory-option]"),
      );
      const hasAccessoryOverflow = accessoryButtons.some(
        (btn) => btn.scrollWidth > btn.clientWidth + 1,
      );
      return {
        stageWidth: stage?.getBoundingClientRect().width ?? 0,
        backdropWidth: backdrop?.getBoundingClientRect().width ?? 0,
        hasAccessoryOverflow,
      };
    });
    expect(splitMetrics.stageWidth).toBeGreaterThan(0);
    expect(
      Math.abs(splitMetrics.stageWidth - splitMetrics.backdropWidth),
    ).toBeLessThanOrEqual(4);
    expect(splitMetrics.hasAccessoryOverflow).toBe(false);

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
    await expect(goldDuckBtn).toHaveAttribute("aria-pressed", "true");
    await expect(headphonesBtn).toHaveAttribute("aria-pressed", "true");

    // Built-in free presets work cleanly for guests.
    const presetGroup = page.getByRole("group", { name: "Built-in presets" });
    await presetGroup.getByRole("button", { name: /Arena/i }).click();

    const wireframe = page.getByTestId("layout-wireframe-preview");
    await expect(wireframe).toHaveAttribute("data-preview-preset", "arena");
    await expect(wireframe).toHaveAttribute("data-preview-box-width", "wide");
    await expect(wireframe).toHaveAttribute(
      "data-preview-hud-density",
      "detailed",
    );

    // Pro Preview Mode is removed and modular custom controls remain locked for guests.
    await expect(
      page.getByRole("button", { name: "Preview Pro Layout" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Save Custom Layout" }),
    ).toHaveCount(0);
    const supportLink = page.getByRole("link", {
      name: /Unlock with Supporter Pack/i,
    });
    await expect(supportLink).toBeVisible();
    await expect(supportLink).toHaveAttribute("href", "/support");
    await expect(
      page
        .getByRole("group", { name: "Race track position" })
        .getByRole("button", { name: "Right" }),
    ).toBeDisabled();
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
        name: "Sign in to join the Global Leaderboard",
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

    const reportBugLink = footer.getByRole("link", { name: "Report a bug" });
    await expect(reportBugLink).toBeVisible();
    await expect(reportBugLink).toHaveAttribute(
      "href",
      /\/issues\/new\?template=bug_report\.yml$/,
    );
    await expect(reportBugLink).toHaveAttribute("target", "_blank");
    await expect(reportBugLink).toHaveAttribute("rel", "noopener noreferrer");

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

  test("6. Sign in popover renders above page content across routes", async ({
    page,
  }) => {
    for (const route of ["/", "/settings", "/leaderboard", "/multiplayer"]) {
      await page.goto(route);

      const signInButton = page.getByRole("button", { name: /^Sign in$/ });
      await signInButton.click();

      const popover = page.getByRole("group", { name: "Sign in providers" });
      await expect(popover).toBeVisible();

      // Check multiple points (especially lower half that overlaps the Solo typing box & Settings controls)
      const box = await popover.boundingBox();
      expect(box).not.toBeNull();
      const { x, y, width, height } = box!;

      const samplePoints = [
        { px: x + width * 0.5, py: y + height * 0.25 },
        { px: x + width * 0.5, py: y + height * 0.65 },
        { px: x + width * 0.5, py: y + height * 0.85 },
      ];

      for (const { px, py } of samplePoints) {
        const isHitInsidePopover = await popover.evaluate(
          (el, point) => {
            const hit = document.elementFromPoint(point.px, point.py);
            return hit !== null && (el === hit || el.contains(hit));
          },
          { px, py },
        );
        expect(
          isHitInsidePopover,
          `Expected Sign in popover to be topmost at (${px}, ${py}) on ${route}`,
        ).toBe(true);
      }

      await page.keyboard.press("Escape");
      await expect(popover).toBeHidden();
    }
  });

  test("7. HTTP security headers are present on pages without CSP errors", async ({
    page,
  }) => {
    const routeCspViolations: string[] = [];
    page.on("console", (msg) => {
      if (
        msg.type() === "error" &&
        /content security policy|refused to (?:connect|load|execute)/i.test(
          msg.text(),
        )
      ) {
        routeCspViolations.push(msg.text());
      }
    });

    const seenNonces = new Set<string>();
    const routes = [
      "/",
      "/profile",
      "/settings",
      "/leaderboard",
      "/multiplayer",
      "/blog",
      "/pricing",
      "/about",
      "/faq",
      "/changelog",
      "/vs/typeracer",
      "/vs/nitro-type",
      "/privacy",
      "/terms",
    ];

    for (const route of routes) {
      const response = await page.goto(route);
      expect(response).not.toBeNull();
      const headers = response!.headers();

      expect(headers["x-frame-options"]).toBe("DENY");
      expect(headers["x-content-type-options"]).toBe("nosniff");
      expect(headers["referrer-policy"]).toBe(
        "strict-origin-when-cross-origin",
      );
      expect(headers["permissions-policy"]).toBe(
        "camera=(), microphone=(), geolocation=()",
      );
      expect(headers["strict-transport-security"]).toBe(
        "max-age=31536000; includeSubDomains",
      );

      const csp = headers["content-security-policy"];
      expect(csp).toBeDefined();
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).not.toContain("'unsafe-eval'");

      const directives = parseCspDirectives(csp!);
      const scriptSrc = directives.get("script-src") ?? [];
      expect(scriptSrc).toContain("'self'");
      expect(scriptSrc).toContain("'strict-dynamic'");
      expect(scriptSrc).not.toContain("'unsafe-inline'");

      const nonceSource = scriptSrc.find((token) =>
        /^'nonce-[A-Za-z0-9+/_-]+={0,2}'$/.test(token),
      );
      expect(
        nonceSource,
        `Expected 'nonce-<random>' in script-src on ${route}`,
      ).toBeDefined();
      const nonce = nonceSource!.slice("'nonce-".length, -1);
      seenNonces.add(nonce);

      expect(directives.get("img-src")).toEqual([
        "'self'",
        "data:",
        "https://avatars.githubusercontent.com",
        "https://lh3.googleusercontent.com",
      ]);

      const html = await response!.text();
      expect(
        html,
        `Expected server-rendered HTML on ${route} to attach request nonce to scripts`,
      ).toContain(`nonce="${nonce}"`);
    }

    expect(seenNonces.size).toBe(routes.length);
    expect(routeCspViolations).toEqual([]);
  });

  test("8. 375px mobile viewport keeps arena playable with 44px tap targets and zero overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/");

    const scrollWidth = await page.evaluate(
      () => document.documentElement.scrollWidth,
    );
    expect(scrollWidth).toBeLessThanOrEqual(375);

    const difficultyGroup = page.getByRole("group", { name: "Difficulty" });
    for (const label of ["Easy", "Medium", "Hard"]) {
      const box = await difficultyGroup
        .getByRole("button", { name: label })
        .boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }

    const restartBox = await page
      .getByRole("button", { name: "Restart" })
      .boundingBox();
    expect(restartBox).not.toBeNull();
    expect(restartBox!.height).toBeGreaterThanOrEqual(44);

    const prompt = page.getByLabel("Typing prompt");
    const typingInput = page.getByLabel("Typing sprint input");
    const firstWord =
      (await prompt.locator('[data-word-index="0"]').textContent())?.trim() ??
      "";
    expect(firstWord.length).toBeGreaterThan(0);

    await prompt.click();
    await expect(typingInput).toBeFocused();
    await page.keyboard.type(firstWord.slice(0, 2));
    await expect(typingInput).toBeFocused();
    await expect(
      prompt.locator('[data-word-index="0"] [data-char-state="correct"]'),
    ).toHaveCount(2);
  });
});
