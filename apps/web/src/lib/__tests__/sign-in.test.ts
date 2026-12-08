import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const signInSocialMock = vi.fn();

vi.mock("../auth-client", () => ({
  signIn: {
    social: (...args: unknown[]) => signInSocialMock(...args),
  },
}));

import { startSocialSignIn } from "../sign-in";

describe("startSocialSignIn", () => {
  beforeEach(() => {
    signInSocialMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns null when signIn.social succeeds", async () => {
    signInSocialMock.mockResolvedValueOnce(undefined);
    await expect(startSocialSignIn("github")).resolves.toBeNull();
    expect(signInSocialMock).toHaveBeenCalledWith({ provider: "github" });
  });

  it("returns error message when signIn.social resolves with { error }", async () => {
    signInSocialMock.mockResolvedValueOnce({
      data: null,
      error: { message: "Invalid OAuth state", statusText: "Bad Request" },
    });

    await expect(startSocialSignIn("google")).resolves.toBe(
      "Invalid OAuth state",
    );
  });

  it("falls back to statusText or default message when error.message is empty", async () => {
    signInSocialMock.mockResolvedValueOnce({
      data: null,
      error: { statusText: "Forbidden" },
    });
    await expect(startSocialSignIn("github")).resolves.toBe("Forbidden");

    signInSocialMock.mockResolvedValueOnce({
      data: null,
      error: {},
    });
    await expect(startSocialSignIn("github")).resolves.toBe(
      "Sign in failed. Please check OAuth configuration.",
    );
  });

  it("returns thrown Error message or network fallback on rejection", async () => {
    signInSocialMock.mockRejectedValueOnce(new Error("Network timeout"));
    await expect(startSocialSignIn("github")).resolves.toBe("Network timeout");

    signInSocialMock.mockRejectedValueOnce("boom");
    await expect(startSocialSignIn("google")).resolves.toBe(
      "Sign in failed. Please check your connection and try again.",
    );
  });
});
