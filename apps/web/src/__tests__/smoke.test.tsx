import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SHARED_VERSION } from "@typing-game/shared";
import { PreferencesProvider } from "@/components/PreferencesProvider";
import HomePage from "../app/page";

describe("HomePage", () => {
  it("mounts without error and displays shared version", () => {
    render(
      <PreferencesProvider>
        <HomePage />
      </PreferencesProvider>,
    );
    expect(screen.getByRole("heading", { name: /typing arena/i })).toBeInTheDocument();
    expect(screen.getByText(new RegExp(SHARED_VERSION))).toBeInTheDocument();
  });
});
