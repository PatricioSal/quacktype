import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuthSessionState } from "@/lib/auth-client";
import { PreferencesProvider } from "../PreferencesProvider";
import { AppNav } from "../AppNav";

const usePathnameMock = vi.fn<() => string | null>(() => null);
const useAuthSessionMock = vi.fn<() => AuthSessionState>(() => ({
  user: null,
  isPending: false,
}));
const signInSocialMock = vi.fn().mockResolvedValue(undefined);
const signInEmailMock = vi.fn().mockResolvedValue({ data: null, error: null });
const signUpEmailMock = vi.fn().mockResolvedValue({ data: null, error: null });
const signOutMock = vi.fn().mockResolvedValue(undefined);

vi.mock("next/navigation", () => ({
  usePathname: () => usePathnameMock(),
}));

vi.mock("@/lib/auth-client", () => ({
  useAuthSession: () => useAuthSessionMock(),
  signIn: {
    social: (...args: unknown[]) => signInSocialMock(...args),
    email: (...args: unknown[]) => signInEmailMock(...args),
  },
  signUp: {
    email: (...args: unknown[]) => signUpEmailMock(...args),
  },
  signOut: (...args: unknown[]) => signOutMock(...args),
}));

describe("AppNav", () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    usePathnameMock.mockReset();
    usePathnameMock.mockReturnValue(null);
    useAuthSessionMock.mockReset();
    useAuthSessionMock.mockReturnValue({ user: null, isPending: false });
    signInSocialMock.mockClear();
    signOutMock.mockClear();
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
    usePathnameMock.mockReturnValue("/leaderboard/global");

    render(
      <PreferencesProvider>
        <AppNav />
      </PreferencesProvider>,
    );

    expect(
      screen.getByRole("link", { name: /^leaderboard$/i }),
    ).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /^solo$/i })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("omits Profile and Settings tabs and renders Friends as an icon link in the top-right bar", () => {
    usePathnameMock.mockReturnValue("/friends");

    const { rerender } = render(
      <PreferencesProvider>
        <AppNav />
      </PreferencesProvider>,
    );

    expect(
      screen.queryByRole("link", { name: /^profile$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /^settings$/i }),
    ).not.toBeInTheDocument();

    const friendsLink = screen.getByRole("link", { name: /^friends$/i });
    expect(friendsLink).toHaveAttribute("href", "/friends");
    expect(friendsLink).toHaveAttribute("aria-current", "page");
    expect(friendsLink.textContent).toBe("");
    expect(friendsLink.querySelector("svg")).not.toBeNull();

    usePathnameMock.mockReturnValue("/friends/requests");
    rerender(
      <PreferencesProvider>
        <AppNav />
      </PreferencesProvider>,
    );

    expect(screen.getByRole("link", { name: /^friends$/i })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("renders Guest display name link to /settings and Sign in menu with GitHub & Google OAuth triggers when signed out", async () => {
    usePathnameMock.mockReturnValue("/");

    render(
      <PreferencesProvider>
        <AppNav />
      </PreferencesProvider>,
    );

    const guestLink = screen.getByRole("link", { name: /guest-/i });
    expect(guestLink).toHaveAttribute("href", "/settings");

    const signInButton = screen.getByRole("button", { name: /^sign in$/i });
    expect(signInButton).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByRole("button", { name: /continue with github/i }),
    ).not.toBeInTheDocument();

    fireEvent.click(signInButton);
    expect(signInButton).toHaveAttribute("aria-expanded", "true");

    const githubBtn = screen.getByRole("button", {
      name: /continue with github/i,
    });
    const googleBtn = screen.getByRole("button", {
      name: /continue with google/i,
    });
    expect(githubBtn).toBeInTheDocument();
    expect(googleBtn).toBeInTheDocument();

    fireEvent.click(githubBtn);
    await waitFor(() =>
      expect(signInSocialMock).toHaveBeenCalledWith({ provider: "github" }),
    );
    await waitFor(() => expect(googleBtn).not.toBeDisabled());

    fireEvent.click(googleBtn);
    await waitFor(() =>
      expect(signInSocialMock).toHaveBeenCalledWith({ provider: "google" }),
    );
    await waitFor(() => expect(githubBtn).not.toBeDisabled());

    fireEvent.keyDown(document, { key: "Escape" });
    expect(signInButton).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByRole("button", { name: /continue with github/i }),
    ).not.toBeInTheDocument();
  });

  it("renders authenticated displayName link to /profile and Sign out button when signed in", () => {
    usePathnameMock.mockReturnValue("/");
    useAuthSessionMock.mockReturnValue({
      user: {
        id: "user_123",
        email: "ada@example.com",
        displayName: "Ada Lovelace",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    render(
      <PreferencesProvider>
        <AppNav />
      </PreferencesProvider>,
    );

    const profileLink = screen.getByRole("link", { name: /ada lovelace/i });
    expect(profileLink).toHaveAttribute("href", "/profile");
    expect(
      screen.queryByRole("button", { name: /^sign in$/i }),
    ).not.toBeInTheDocument();

    const signOutButton = screen.getByRole("button", { name: /^sign out$/i });
    fireEvent.click(signOutButton);
    expect(signOutMock).toHaveBeenCalledTimes(1);
  });

  it("surfaces inline error alert when social sign-in returns an error instead of failing silently", async () => {
    usePathnameMock.mockReturnValue("/");
    signInSocialMock.mockResolvedValueOnce({
      error: { message: "Invalid origin" },
    });

    render(
      <PreferencesProvider>
        <AppNav />
      </PreferencesProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /^sign in$/i }));
    fireEvent.click(screen.getByRole("button", { name: /continue with google/i }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Invalid origin");
  });

  it("closes the Sign in dropdown when clicking legal links inside EmailAuthForm or on route change", () => {
    usePathnameMock.mockReturnValue("/");

    const { rerender } = render(
      <PreferencesProvider>
        <AppNav />
      </PreferencesProvider>,
    );

    const signInButton = screen.getByRole("button", { name: /^sign in$/i });
    fireEvent.click(signInButton);
    expect(signInButton).toHaveAttribute("aria-expanded", "true");

    // Switch to Create account tab and click Terms of Service link -> closes dropdown
    fireEvent.click(screen.getByRole("tab", { name: /create account/i }));
    fireEvent.click(screen.getByRole("link", { name: /terms of service/i }));
    expect(signInButton).toHaveAttribute("aria-expanded", "false");

    // Reopen and simulate route navigation -> closes dropdown via pathname effect
    fireEvent.click(signInButton);
    expect(signInButton).toHaveAttribute("aria-expanded", "true");

    usePathnameMock.mockReturnValue("/privacy");
    rerender(
      <PreferencesProvider>
        <AppNav />
      </PreferencesProvider>,
    );
    expect(signInButton).toHaveAttribute("aria-expanded", "false");
  });

  it("elevates the header stacking context above page content so the Sign in popover is never obscured", () => {
    usePathnameMock.mockReturnValue("/");

    render(
      <PreferencesProvider>
        <AppNav />
      </PreferencesProvider>,
    );

    const header = screen.getByRole("banner");
    expect(header.className).toMatch(/\brelative\b/);
    expect(header.className).toMatch(/\bz-(?:40|50)\b/);
  });

  it("hides Blog link by default and renders it active on /blog routes when showBlog is true", () => {
    usePathnameMock.mockReturnValue("/blog/sample-post");

    const { rerender } = render(
      <PreferencesProvider>
        <AppNav />
      </PreferencesProvider>,
    );

    expect(
      screen.queryByRole("link", { name: /^blog$/i }),
    ).not.toBeInTheDocument();

    rerender(
      <PreferencesProvider>
        <AppNav showBlog />
      </PreferencesProvider>,
    );

    const blogLink = screen.getByRole("link", { name: /^blog$/i });
    expect(blogLink).toHaveAttribute("href", "/blog");
    expect(blogLink).toHaveAttribute("aria-current", "page");
  });
});
