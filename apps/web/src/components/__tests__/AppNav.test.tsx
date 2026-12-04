import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PreferencesProvider } from "../PreferencesProvider";
import { AppNav } from "../AppNav";

const usePathnameMock = vi.fn<() => string | null>(() => null);

vi.mock("next/navigation", () => ({
  usePathname: () => usePathnameMock(),
}));

describe("AppNav", () => {
  afterEach(() => {
    cleanup();
    usePathnameMock.mockReset();
    usePathnameMock.mockReturnValue(null);
  });

  it("renders safely when usePathname returns null and uses wrapping layout classes", () => {
    usePathnameMock.mockReturnValue(null);

    render(
      <PreferencesProvider>
        <AppNav />
      </PreferencesProvider>,
    );

    const nav = screen.getByRole("navigation", { name: /primary navigation/i });
    expect(nav.className).toContain("flex-wrap");
    expect(nav.className).toContain("min-h-14");
    expect(screen.getByRole("link", { name: /^solo$/i })).not.toHaveAttribute(
      "aria-current",
    );
    expect(
      screen.getByRole("link", { name: /^multiplayer$/i }),
    ).not.toHaveAttribute("aria-current");
  });

  it("marks nested route links active when pathname matches prefix", () => {
    usePathnameMock.mockReturnValue("/settings/profile");

    render(
      <PreferencesProvider>
        <AppNav />
      </PreferencesProvider>,
    );

    expect(screen.getByRole("link", { name: /^settings$/i })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: /^solo$/i })).not.toHaveAttribute(
      "aria-current",
    );
  });
});
