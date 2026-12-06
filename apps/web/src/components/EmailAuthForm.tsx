"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
import { DisplayNameSchema } from "@typing-game/shared";
import { signIn, signUp } from "@/lib/auth-client";

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

export interface EmailAuthFormProps {
  compact?: boolean;
  onSuccess?: () => void;
  onNavigate?: () => void;
}

type AuthFormMode = "signin" | "signup";

type BetterAuthResult =
  | {
      data?: unknown;
      error?: { message?: string; statusText?: string } | null;
    }
  | undefined;

export function EmailAuthForm({
  compact = false,
  onSuccess,
  onNavigate,
}: EmailAuthFormProps) {
  const [mode, setMode] = useState<AuthFormMode>("signin");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [acceptedPolicies, setAcceptedPolicies] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();
  const policiesId = useId();

  function switchMode(nextMode: AuthFormMode) {
    setMode(nextMode);
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("Please enter a valid email address.");
      return;
    }

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }

    if (password.length > MAX_PASSWORD_LENGTH) {
      setError(`Password must be at most ${MAX_PASSWORD_LENGTH} characters.`);
      return;
    }

    let validatedName = "";
    if (mode === "signup") {
      const parsedName = DisplayNameSchema.safeParse(displayName);
      if (!parsedName.success) {
        setError(
          "Display name must be 2–20 characters (letters, numbers, spaces, _ or -).",
        );
        return;
      }
      validatedName = parsedName.data;

      if (!acceptedPolicies) {
        setError(
          "Please confirm you meet the minimum age requirement and agree to the Terms of Service and Privacy Policy.",
        );
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const result = (
        mode === "signup"
          ? await signUp.email({
              email: trimmedEmail,
              password,
              name: validatedName,
            })
          : await signIn.email({
              email: trimmedEmail,
              password,
            })
      ) as BetterAuthResult;

      if (result?.error) {
        setError(
          result.error.message ||
            result.error.statusText ||
            (mode === "signup"
              ? "Could not create account. Please try again."
              : "Invalid email or password."),
        );
        return;
      }

      setPassword("");
      onSuccess?.();
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Authentication failed. Please try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const inputClass =
    "w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]";

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      noValidate
      aria-label="Email and password authentication"
      className={compact ? "space-y-2" : "space-y-3"}
    >
      <div
        role="tablist"
        aria-label="Email authentication mode"
        className="grid grid-cols-2 rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5 text-[11px]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "signin"}
          onClick={() => switchMode("signin")}
          className={`rounded px-2 py-1 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
            mode === "signin"
              ? "bg-[var(--surface-alt)] text-[var(--text)]"
              : "text-[var(--muted)] hover:text-[var(--text)]"
          }`}
        >
          Sign in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "signup"}
          onClick={() => switchMode("signup")}
          className={`rounded px-2 py-1 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
            mode === "signup"
              ? "bg-[var(--surface-alt)] text-[var(--text)]"
              : "text-[var(--muted)] hover:text-[var(--text)]"
          }`}
        >
          Create account
        </button>
      </div>

      {mode === "signup" ? (
        <div className="space-y-1">
          <label
            htmlFor={nameId}
            className="block text-[11px] font-medium text-[var(--muted)]"
          >
            Display name
          </label>
          <input
            id={nameId}
            name="name"
            type="text"
            autoComplete="nickname"
            placeholder="SpeedTyper"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            className={inputClass}
          />
        </div>
      ) : null}

      <div className="space-y-1">
        <label
          htmlFor={emailId}
          className="block text-[11px] font-medium text-[var(--muted)]"
        >
          Email
        </label>
        <input
          id={emailId}
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className={inputClass}
        />
      </div>

      <div className="space-y-1">
        <label
          htmlFor={passwordId}
          className="block text-[11px] font-medium text-[var(--muted)]"
        >
          Password
        </label>
        <input
          id={passwordId}
          name="password"
          type="password"
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          placeholder="At least 8 characters"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className={inputClass}
        />
      </div>

      {mode === "signup" ? (
        <div className="flex items-start gap-2 pt-0.5">
          <input
            id={policiesId}
            name="acceptedPolicies"
            type="checkbox"
            required
            checked={acceptedPolicies}
            onChange={(event) => setAcceptedPolicies(event.target.checked)}
            className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border border-[var(--border)] bg-[var(--bg)] accent-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          />
          <label
            htmlFor={policiesId}
            className="text-[11px] leading-snug text-[var(--muted)]"
          >
            I confirm I am at least 13 years old (16+ in the EEA/UK) and agree
            to the{" "}
            <Link
              href="/terms"
              onClick={() => onNavigate?.()}
              className="text-[var(--accent)] underline-offset-2 hover:underline"
            >
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link
              href="/privacy"
              onClick={() => onNavigate?.()}
              className="text-[var(--accent)] underline-offset-2 hover:underline"
            >
              Privacy Policy
            </Link>
            .
          </label>
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="rounded border border-[var(--error)]/40 bg-[var(--error)]/10 px-2 py-1 text-[11px] text-[var(--error)]"
        >
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={isSubmitting}
        className="flex w-full items-center justify-center rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        {isSubmitting
          ? mode === "signup"
            ? "Creating account…"
            : "Signing in…"
          : mode === "signup"
            ? "Create account"
            : "Sign in with Email"}
      </button>
    </form>
  );
}
