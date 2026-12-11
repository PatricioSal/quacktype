import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AppFooter, getBugReportUrl } from "../AppFooter";

describe("getBugReportUrl", () => {
  it("falls back to the default repository URL when env value is missing or blank", () => {
    expect(getBugReportUrl(undefined)).toBe(
      "https://github.com/PatricioSal/typing-game/issues/new?template=bug_report.yml",
    );
    expect(getBugReportUrl("   ")).toBe(
      "https://github.com/PatricioSal/typing-game/issues/new?template=bug_report.yml",
    );
  });

  it("trims whitespace and trailing slashes from a custom repo URL", () => {
    expect(getBugReportUrl("  https://github.com/acme/typing-arena///  ")).toBe(
      "https://github.com/acme/typing-arena/issues/new?template=bug_report.yml",
    );
  });

  it("rejects non-http(s) URLs and falls back to the default repository URL", () => {
    expect(getBugReportUrl("javascript:alert(1)")).toBe(
      "https://github.com/PatricioSal/typing-game/issues/new?template=bug_report.yml",
    );
    expect(getBugReportUrl("not-a-valid-url")).toBe(
      "https://github.com/PatricioSal/typing-game/issues/new?template=bug_report.yml",
    );
  });
});

describe("AppFooter", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders Report a bug alongside Privacy Policy and Terms of Service with safe new-tab attributes", () => {
    render(<AppFooter />);

    const reportLink = screen.getByRole("link", { name: /report a bug/i });
    expect(reportLink).toHaveAttribute(
      "href",
      "https://github.com/PatricioSal/typing-game/issues/new?template=bug_report.yml",
    );
    expect(reportLink).toHaveAttribute("target", "_blank");
    expect(reportLink).toHaveAttribute("rel", "noopener noreferrer");

    expect(
      screen.getByRole("link", { name: /privacy policy/i }),
    ).toHaveAttribute("href", "/privacy");
    expect(
      screen.getByRole("link", { name: /terms of service/i }),
    ).toHaveAttribute("href", "/terms");
    expect(screen.getByRole("link", { name: /pricing/i })).toHaveAttribute(
      "href",
      "/pricing",
    );
    expect(screen.getByRole("link", { name: /^about$/i })).toHaveAttribute(
      "href",
      "/about",
    );
    expect(screen.getByRole("link", { name: /^faq$/i })).toHaveAttribute(
      "href",
      "/faq",
    );
    expect(screen.getByRole("link", { name: /changelog/i })).toHaveAttribute(
      "href",
      "/changelog",
    );
    expect(
      screen.getByRole("link", { name: /vs typeracer/i }),
    ).toHaveAttribute("href", "/vs/typeracer");
    expect(
      screen.getByRole("link", { name: /vs nitro type/i }),
    ).toHaveAttribute("href", "/vs/nitro-type");
  });
});
