import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import PrivacyPage from "../page";

describe("PrivacyPage", () => {
  afterEach(() => {
    cleanup();
  });

  it("discloses Cloudflare Workers and Durable Objects as subprocessors and session IP/User-Agent metadata deletion", () => {
    render(<PrivacyPage />);

    const article = screen.getByRole("article");
    expect(article).toHaveTextContent(/Cloudflare/i);
    expect(article).toHaveTextContent(/Workers/i);
    expect(article).toHaveTextContent(/Durable Objects/i);
    expect(article).toHaveTextContent(/live multiplayer rooms/i);

    expect(article).toHaveTextContent(/IP address/i);
    expect(article).toHaveTextContent(/User-Agent/i);
    expect(article).toHaveTextContent(/security and rate limiting/i);
    expect(article).toHaveTextContent(/deleted/i);

    expect(article).toHaveTextContent(/Stripe/i);
    expect(article).toHaveTextContent(/Supporter Pack/i);
  });
});
