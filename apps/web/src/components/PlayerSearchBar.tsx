"use client";

import Link from "next/link";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  PlayerSearchQuerySchema,
  PlayerSearchResponseSchema,
  resolveDuckCosmetics,
  type PlayerSearchResultDto,
} from "@typing-game/shared";
import { formatWpm } from "@/lib/format";
import { DuckAvatar } from "./DuckAvatar";

const SEARCH_DEBOUNCE_MS = 250;

export interface PlayerSearchBarProps {
  renderAction?: (player: PlayerSearchResultDto) => ReactNode;
}

/**
 * Search bar for discovering public QuackType player profiles by display name.
 * Performs zero fetches on mount and rejects invalid/email-like inputs client-side.
 */
export function PlayerSearchBar({ renderAction }: PlayerSearchBarProps = {}) {
  const inputId = useId();
  const [query, setQuery] = useState<string>("");
  const [results, setResults] = useState<PlayerSearchResultDto[] | null>(null);
  const [searchedQuery, setSearchedQuery] = useState<string>("");
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [validationHint, setValidationHint] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
      }
      abortRef.current?.abort();
    };
  }, []);

  async function executeSearch(rawQuery: string) {
    const parsed = PlayerSearchQuerySchema.safeParse({ q: rawQuery });
    if (!parsed.success) {
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsSearching(true);
    setError(null);

    try {
      const response = await fetch(
        `/api/players?q=${encodeURIComponent(parsed.data.q)}`,
        { signal: controller.signal },
      );

      if (controller.signal.aborted) {
        return;
      }

      if (response.status === 429) {
        setResults(null);
        setError("Too many searches right now. Please wait a moment.");
        setIsSearching(false);
        return;
      }

      if (!response.ok) {
        setResults(null);
        setError("Unable to search players right now.");
        setIsSearching(false);
        return;
      }

      const json: unknown = await response.json();
      if (controller.signal.aborted) {
        return;
      }

      const validated = PlayerSearchResponseSchema.safeParse(json);
      if (!validated.success) {
        setResults(null);
        setError("Unable to search players right now.");
        setIsSearching(false);
        return;
      }

      setSearchedQuery(validated.data.query);
      setResults(validated.data.players);
      setIsSearching(false);
    } catch (err: unknown) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError")
      ) {
        return;
      }
      setResults(null);
      setError("Unable to search players right now.");
      setIsSearching(false);
    }
  }

  function handleQueryChange(nextRaw: string) {
    setQuery(nextRaw);
    setError(null);

    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const trimmed = nextRaw.trim();
    if (trimmed.length === 0) {
      abortRef.current?.abort();
      setResults(null);
      setSearchedQuery("");
      setValidationHint(null);
      setIsSearching(false);
      return;
    }

    if (trimmed.length < 2) {
      abortRef.current?.abort();
      setResults(null);
      setValidationHint("Enter at least 2 characters to search players.");
      setIsSearching(false);
      return;
    }

    const parsed = PlayerSearchQuerySchema.safeParse({ q: trimmed });
    if (!parsed.success) {
      abortRef.current?.abort();
      setResults(null);
      setValidationHint(
        "Use only letters, numbers, spaces, hyphens, or underscores (up to 20 characters).",
      );
      setIsSearching(false);
      return;
    }

    setValidationHint(null);
    debounceTimerRef.current = setTimeout(() => {
      void executeSearch(parsed.data.q);
    }, SEARCH_DEBOUNCE_MS);
  }

  function handleClear() {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    abortRef.current?.abort();
    setQuery("");
    setResults(null);
    setSearchedQuery("");
    setValidationHint(null);
    setError(null);
    setIsSearching(false);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const trimmed = query.trim();
    if (trimmed.length === 0) {
      return;
    }

    if (trimmed.length < 2) {
      setValidationHint("Enter at least 2 characters to search players.");
      return;
    }

    const parsed = PlayerSearchQuerySchema.safeParse({ q: trimmed });
    if (!parsed.success) {
      setValidationHint(
        "Use only letters, numbers, spaces, hyphens, or underscores (up to 20 characters).",
      );
      return;
    }

    setValidationHint(null);
    void executeSearch(parsed.data.q);
  }

  return (
    <section
      aria-label="Find players"
      className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-2 sm:flex-row sm:items-center"
      >
        <label htmlFor={inputId} className="sr-only">
          Search players by display name
        </label>
        <div className="relative flex-1">
          <input
            id={inputId}
            type="search"
            value={query}
            onChange={(event) => handleQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                handleClear();
              }
            }}
            placeholder="Search public players by display name…"
            autoComplete="off"
            maxLength={40}
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={isSearching}
            className="inline-flex items-center justify-center rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            {isSearching ? "Searching…" : "Search"}
          </button>
          {query.length > 0 || results !== null ? (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Clear
            </button>
          ) : null}
        </div>
      </form>

      {validationHint ? (
        <p role="status" className="text-xs text-[var(--muted)]">
          {validationHint}
        </p>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-[var(--error)]/40 bg-[var(--error)]/10 px-3 py-2 text-xs text-[var(--error)]"
        >
          {error}
        </p>
      ) : null}

      {results !== null ? (
        results.length === 0 ? (
          <p
            role="status"
            className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/40 px-3.5 py-3 text-xs text-[var(--muted)]"
          >
            No public players found matching &ldquo;{searchedQuery}&rdquo;.
          </p>
        ) : (
          <ul
            aria-label="Matching public players"
            className="divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/30"
          >
            {results.map((player) => (
              <li
                key={player.id}
                className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-sm transition-colors hover:bg-[var(--surface-alt)]/70"
              >
                <Link
                  href={`/players/${encodeURIComponent(player.id)}`}
                  className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <DuckAvatar
                      duck={resolveDuckCosmetics(player.duck)}
                      size={28}
                      framed
                    />
                    <span className="truncate font-medium text-[var(--text)]">
                      {player.displayName}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-3 text-xs tabular-nums text-[var(--muted)]">
                    {player.bestWpmTenths !== null ? (
                      <span className="font-semibold text-[var(--accent)]">
                        Best {formatWpm(player.bestWpmTenths)} WPM
                      </span>
                    ) : null}
                    <span>Avg {formatWpm(player.avgWpmTenths)} WPM</span>
                    <span>
                      {player.gamesPlayed.toLocaleString("en-US")}{" "}
                      {player.gamesPlayed === 1 ? "game" : "games"}
                    </span>
                  </span>
                </Link>
                {renderAction ? (
                  <div className="shrink-0">{renderAction(player)}</div>
                ) : null}
              </li>
            ))}
          </ul>
        )
      ) : null}
    </section>
  );
}
