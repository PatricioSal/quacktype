import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Plan } from "@typing-game/shared";
import * as authClientModule from "@/lib/auth-client";
import * as preferencesModule from "@/components/PreferencesProvider";
import { HeyCatchIdentitySync } from "../HeyCatchIdentitySync";

const setIdentityMock = vi.fn();
const setPersonPropertiesMock = vi.fn();
const resetIdentityMock = vi.fn();

vi.mock("@heycatch/sdk", () => ({
  analytics: {
    setIdentity: (...args: unknown[]) => setIdentityMock(...args),
    setPersonProperties: (...args: unknown[]) =>
      setPersonPropertiesMock(...args),
    resetIdentity: (...args: unknown[]) => resetIdentityMock(...args),
  },
}));

describe("HeyCatchIdentitySync", () => {
  beforeEach(() => {
    setIdentityMock.mockReset();
    setPersonPropertiesMock.mockReset();
    resetIdentityMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  function mockPreferences(displayName: string, plan: Plan = "free") {
    vi.spyOn(preferencesModule, "usePreferences").mockReturnValue({
      guest: {
        guestId: "00000000-0000-4000-8000-000000000000",
        displayName,
      },
      plan,
    } as ReturnType<typeof preferencesModule.usePreferences>);
  }

  it("does nothing for anonymous guests or while session is pending", () => {
    mockPreferences("Guest-1234", "free");
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: null,
      isPending: true,
    });

    const { rerender } = render(<HeyCatchIdentitySync />);
    expect(setIdentityMock).not.toHaveBeenCalled();
    expect(setPersonPropertiesMock).not.toHaveBeenCalled();
    expect(resetIdentityMock).not.toHaveBeenCalled();

    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: null,
      isPending: false,
    });
    rerender(<HeyCatchIdentitySync />);

    expect(setIdentityMock).not.toHaveBeenCalled();
    expect(setPersonPropertiesMock).not.toHaveBeenCalled();
    expect(resetIdentityMock).not.toHaveBeenCalled();
  });

  it("identifies once on sign-in, updates changed properties, avoids duplicate calls, and resets on sign-out", () => {
    mockPreferences("FastDuck", "free");
    const useAuthSessionSpy = vi
      .spyOn(authClientModule, "useAuthSession")
      .mockReturnValue({
        user: {
          id: "usr-1",
          email: "duck@example.com",
          displayName: "FastDuck",
          image: null,
          plan: "free",
          role: "user",
          createdAt: "2026-12-01T00:00:00.000Z",
        },
        isPending: false,
      });

    const { rerender } = render(<HeyCatchIdentitySync />);

    expect(setIdentityMock).toHaveBeenCalledTimes(1);
    expect(setIdentityMock).toHaveBeenCalledWith(
      "usr-1",
      { email: "duck@example.com", name: "FastDuck", plan: "free" },
      { signup_date: "2026-12-01T00:00:00.000Z" },
    );
    expect(setPersonPropertiesMock).not.toHaveBeenCalled();

    // Unchanged re-render must not emit duplicate SDK calls.
    rerender(<HeyCatchIdentitySync />);
    expect(setIdentityMock).toHaveBeenCalledTimes(1);
    expect(setPersonPropertiesMock).not.toHaveBeenCalled();

    // Plan or display name change updates person properties without re-identifying.
    mockPreferences("ProDuck", "pro");
    rerender(<HeyCatchIdentitySync />);
    expect(setIdentityMock).toHaveBeenCalledTimes(1);
    expect(setPersonPropertiesMock).toHaveBeenCalledTimes(1);
    expect(setPersonPropertiesMock).toHaveBeenCalledWith({
      email: "duck@example.com",
      name: "ProDuck",
      plan: "pro",
    });

    // Sign-out resets identity.
    useAuthSessionSpy.mockReturnValue({
      user: null,
      isPending: false,
    });
    rerender(<HeyCatchIdentitySync />);
    expect(resetIdentityMock).toHaveBeenCalledTimes(1);
  });
});
