import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmailAuthForm } from "../EmailAuthForm";

const signInEmailMock = vi.fn().mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
const signUpEmailMock = vi.fn().mockResolvedValue({ data: { user: { id: "u2" } }, error: null });

vi.mock("@/lib/auth-client", () => ({
  signIn: {
    email: (...args: unknown[]) => signInEmailMock(...args),
  },
  signUp: {
    email: (...args: unknown[]) => signUpEmailMock(...args),
  },
}));

describe("EmailAuthForm", () => {
  afterEach(() => {
    cleanup();
    signInEmailMock.mockReset();
    signInEmailMock.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    signUpEmailMock.mockReset();
    signUpEmailMock.mockResolvedValue({ data: { user: { id: "u2" } }, error: null });
  });

  it("validates email & password length and signs in via signIn.email", async () => {
    const onSuccess = vi.fn();
    render(<EmailAuthForm onSuccess={onSuccess} />);

    // Invalid email rejected locally without calling signIn.email
    fireEvent.change(screen.getByLabelText(/^email$/i), {
      target: { value: "not-an-email" },
    });
    fireEvent.change(screen.getByLabelText(/^password$/i), {
      target: { value: "short" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in with email/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/valid email/i);
    expect(signInEmailMock).not.toHaveBeenCalled();

    // Valid email + short password rejected
    fireEvent.change(screen.getByLabelText(/^email$/i), {
      target: { value: "ada@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in with email/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/at least 8 characters/i);
    expect(signInEmailMock).not.toHaveBeenCalled();

    // Valid credentials call signIn.email and invoke onSuccess
    fireEvent.change(screen.getByLabelText(/^password$/i), {
      target: { value: "supersecret123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in with email/i }));

    await waitFor(() =>
      expect(signInEmailMock).toHaveBeenCalledWith({
        email: "ada@example.com",
        password: "supersecret123",
      }),
    );
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  });

  it("surfaces server auth errors from signIn.email in role=alert", async () => {
    signInEmailMock.mockResolvedValueOnce({
      data: null,
      error: { message: "Invalid email or password" },
    });

    render(<EmailAuthForm />);
    fireEvent.change(screen.getByLabelText(/^email$/i), {
      target: { value: "ada@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^password$/i), {
      target: { value: "wrongpass123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in with email/i }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Invalid email or password");
  });

  it("switches to Create account mode, validates display name, and submits signUp.email", async () => {
    const onSuccess = vi.fn();
    render(<EmailAuthForm onSuccess={onSuccess} />);

    fireEvent.click(screen.getByRole("tab", { name: /create account/i }));

    const nameInput = screen.getByLabelText(/display name/i);
    fireEvent.change(nameInput, { target: { value: "x" } });
    fireEvent.change(screen.getByLabelText(/^email$/i), {
      target: { value: "new@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^password$/i), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /create account/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/display name must be 2–20/i);
    expect(signUpEmailMock).not.toHaveBeenCalled();

    fireEvent.change(nameInput, { target: { value: "  FastTyper_9  " } });
    fireEvent.click(screen.getByRole("button", { name: /create account/i }));

    await waitFor(() =>
      expect(signUpEmailMock).toHaveBeenCalledWith({
        email: "new@example.com",
        password: "password123",
        name: "FastTyper_9",
      }),
    );
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  });
});
