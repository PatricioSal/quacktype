import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RoomPlayerState } from "@typing-game/shared";
import * as authClientModule from "../../lib/auth-client";
import { PreferencesProvider } from "../PreferencesProvider";
import { RaceTrack } from "../RaceTrack";
import { SupportView } from "../SupportView";

describe("SupportView & RaceTrack Supporter Badges / Trails", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("renders Supporter Pack & Tip cards, prompts guest sign-in on checkout, and handles cancelled/unconfigured states", () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: null,
      isPending: false,
    });

    render(
      <PreferencesProvider>
        <SupportView billingEnabled={false} initialStatus="cancelled" />
      </PreferencesProvider>,
    );

    expect(screen.getByTestId("support-cancelled-banner")).toHaveTextContent(
      /no charge was made/i,
    );
    expect(screen.getByTestId("billing-unconfigured-notice")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /supporter pack/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /leave a tip/i }),
    ).toBeInTheDocument();

    const unlockBtn = screen.getByRole("button", {
      name: /sign in to unlock/i,
    });
    expect(unlockBtn).toBeDisabled();
  });

  it("prompts guest to sign in when billing is enabled and guest clicks Unlock", () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: null,
      isPending: false,
    });

    render(
      <PreferencesProvider>
        <SupportView billingEnabled />
      </PreferencesProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /sign in to unlock/i }),
    );
    expect(
      screen.getByRole("region", { name: /sign in to support quacktype/i }),
    ).toBeInTheDocument();
  });

  it("confirms completed checkout on return and displays thank-you banner", async () => {
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "usr-supporter",
        email: "sup@example.com",
        displayName: "Sup",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.startsWith("/api/billing/confirm")) {
          return new Response(
            JSON.stringify({
              status: "completed",
              plan: "pro",
              isDonor: true,
              totalDonatedCents: 500,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            visualSettings: {
              theme: "obsidian",
              fontFamily: "jetbrains-mono",
              fontSize: "md",
              caretStyle: "bar",
              smoothCaret: true,
              showLiveWpm: true,
              showLiveAccuracy: true,
              soundEnabled: false,
            },
            activeLayout: {
              presetId: "minimal",
              raceTrackPosition: "hidden",
              typingBoxWidth: "standard",
              sparklinePosition: "bottom",
              rivalDisplay: "inline-cursors",
              hudDensity: "compact",
            },
            displayName: "Sup",
            plan: "pro",
            role: "user",
            isDonor: true,
            totalDonatedCents: 500,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      });

    render(
      <PreferencesProvider>
        <SupportView
          billingEnabled
          initialStatus="success"
          initialSessionId="cs_test_999"
        />
      </PreferencesProvider>,
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith("/api/billing/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: "cs_test_999" }),
      });
    });
    expect(screen.getByTestId("support-success-banner")).toHaveTextContent(
      /thank you for supporting quacktype/i,
    );
  });

  it("renders live duck trails and supporter/donor badges on RaceTrack", () => {
    const players: RoomPlayerState[] = [
      {
        playerId: "user:1",
        displayName: "GoldDuck",
        isGuest: false,
        role: "racer",
        status: "connected",
        isHost: true,
        completedWords: 6,
        charIndex: 30,
        wpmTenths: 950,
        accuracyBps: 9800,
        placement: null,
        durationMs: null,
        duck: {
          finish: "royal-obsidian",
          accessory: "golden-top-hat",
          trail: "gold-stardust",
          frame: "supporter-gold",
        },
        badge: "supporter",
      },
      {
        playerId: "user:2",
        displayName: "HeartDuck",
        isGuest: false,
        role: "racer",
        status: "connected",
        isHost: false,
        completedWords: 4,
        charIndex: 20,
        wpmTenths: 720,
        accuracyBps: 9600,
        placement: null,
        durationMs: null,
        duck: {
          finish: "coral",
          accessory: "shades",
          trail: "subtle-ripple",
        },
        badge: "donor",
      },
    ];

    render(
      <RaceTrack
        players={players}
        selfPlayerId="user:1"
        totalWords={10}
        promptLength={60}
        position="top"
      />,
    );

    expect(screen.getByTestId("player-badge-supporter")).toBeInTheDocument();
    expect(screen.getByTestId("player-badge-donor")).toBeInTheDocument();
    const trails = screen.getAllByTestId("duck-trail-effect");
    expect(
      trails.some(
        (el) => el.getAttribute("data-duck-trail") === "gold-stardust",
      ),
    ).toBe(true);
    expect(
      trails.some(
        (el) => el.getAttribute("data-duck-trail") === "subtle-ripple",
      ),
    ).toBe(true);
  });
});
