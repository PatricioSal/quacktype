import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SHARED_VERSION } from "@typing-game/shared";
import { PreferencesProvider } from "@/components/PreferencesProvider";
import HomePage from "../app/page";

describe("HomePage", () => {
  it("mounts without error and displays visible heading and shared version", async () => {
    const pageElement = await HomePage();
    render(<PreferencesProvider>{pageElement}</PreferencesProvider>);
    expect(
      screen.getByRole("heading", { level: 1, name: /quacktype/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(`v${SHARED_VERSION.replace(/\./g, "\\.")}`)),
    ).toBeInTheDocument();
  });
});
