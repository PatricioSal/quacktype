"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  isPrintableCharacterKey,
  type GeneratedPrompt,
  type LayoutConfig,
  type TypingState,
  type VisualSettings,
} from "@typing-game/shared";

export const BOX_WIDTH_CLASS: Record<LayoutConfig["typingBoxWidth"], string> = {
  narrow: "max-w-2xl",
  standard: "max-w-4xl",
  wide: "max-w-6xl",
};

// Single zero-width sentinel character kept in the hidden input so mobile/IME
// virtual keyboards still emit an input/change event when Backspace is pressed.
export const INPUT_SENTINEL = "\u200B";

function isHandledTypingKey(key: string): boolean {
  return key === "Backspace" || key === " " || isPrintableCharacterKey(key);
}

export interface TypingPromptProps {
  prompt: GeneratedPrompt | null;
  typingState: TypingState;
  caretStyle: VisualSettings["caretStyle"];
  smoothCaret: boolean;
  disabled?: boolean;
  ariaBusy?: boolean;
  pulseIdleCaret?: boolean;
  headerSlot?: ReactNode;
  canAcceptInput?: (nowMs: number) => boolean;
  onKeystroke: (key: string, nowMs: number) => void;
  onPasteBlocked: () => void;
  onInputFocus?: () => void;
  renderRivalMarkers?: (wordIndex: number, charIndex: number) => ReactNode;
}

/**
 * Shared keyboard-first typing prompt surface: word/character grid,
 * bar/block/underline carets, hidden mobile/IME sentinel input,
 * paste/drop blocking, focus prompt overlay, and optional rival cursor slot.
 */
export function TypingPrompt({
  prompt,
  typingState,
  caretStyle,
  smoothCaret,
  disabled = false,
  ariaBusy = false,
  pulseIdleCaret = false,
  headerSlot,
  canAcceptInput,
  onKeystroke,
  onPasteBlocked,
  onInputFocus,
  renderRivalMarkers,
}: TypingPromptProps) {
  const [isFocused, setIsFocused] = useState<boolean>(true);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const disabledRef = useRef<boolean>(disabled);
  disabledRef.current = disabled;
  const statusRef = useRef<TypingState["status"]>(typingState.status);
  statusRef.current = typingState.status;
  const canAcceptInputRef = useRef(canAcceptInput);
  canAcceptInputRef.current = canAcceptInput;
  const onKeystrokeRef = useRef(onKeystroke);
  onKeystrokeRef.current = onKeystroke;
  const onPasteBlockedRef = useRef(onPasteBlocked);
  onPasteBlockedRef.current = onPasteBlocked;
  const onInputFocusRef = useRef(onInputFocus);
  onInputFocusRef.current = onInputFocus;

  const syncInputCaretToSentinelEnd = useCallback(() => {
    const input = inputRef.current;
    if (!input || document.activeElement !== input) {
      return;
    }
    try {
      input.setSelectionRange(INPUT_SENTINEL.length, INPUT_SENTINEL.length);
    } catch {
      // Ignore selection range errors on unsupported inputs/environments.
    }
  }, []);

  const focusTypingInput = useCallback(() => {
    if (disabledRef.current) {
      return;
    }
    inputRef.current?.focus({ preventScroll: true });
    syncInputCaretToSentinelEnd();
  }, [syncInputCaretToSentinelEnd]);

  useEffect(() => {
    if (!disabled && prompt !== null) {
      focusTypingInput();
    }
  }, [disabled, prompt, focusTypingInput]);

  const canRecordInput = useCallback((nowMs: number): boolean => {
    if (disabledRef.current || statusRef.current === "finished") {
      return false;
    }
    return canAcceptInputRef.current ? canAcceptInputRef.current(nowMs) : true;
  }, []);

  const handlePaste = useCallback(
    (event: ClipboardEvent<HTMLInputElement>) => {
      event.preventDefault();
      event.stopPropagation();
      if (!canRecordInput(Date.now())) {
        return;
      }
      onPasteBlockedRef.current();
    },
    [canRecordInput],
  );

  const handleDrop = useCallback(
    (event: DragEvent<HTMLInputElement>) => {
      event.preventDefault();
      event.stopPropagation();
      if (!canRecordInput(Date.now())) {
        return;
      }
      onPasteBlockedRef.current();
    },
    [canRecordInput],
  );

  const handleContainerDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      if (event.target === inputRef.current) {
        return;
      }
      if (!canRecordInput(Date.now())) {
        return;
      }
      onPasteBlockedRef.current();
    },
    [canRecordInput],
  );

  const handleKeyDown = useCallback((event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Tab") {
      // Allow native Tab traversal directly to controls right after this input.
      return;
    }

    if (event.ctrlKey || event.metaKey || event.altKey) {
      // Never treat modifier shortcuts as typed errors; let browser paste fire onPaste.
      return;
    }

    if (!isHandledTypingKey(event.key)) {
      // Unidentified/Process keys from mobile/IME virtual keyboards fall through to onChange.
      return;
    }

    if (disabledRef.current || statusRef.current === "finished") {
      return;
    }

    const now = Date.now();
    if (canAcceptInputRef.current && !canAcceptInputRef.current(now)) {
      event.preventDefault();
      return;
    }

    event.preventDefault();
    onKeystrokeRef.current(event.key, now);
  }, []);

  const handleInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      if (disabledRef.current || statusRef.current === "finished") {
        return;
      }

      const now = Date.now();
      if (canAcceptInputRef.current && !canAcceptInputRef.current(now)) {
        event.target.value = INPUT_SENTINEL;
        queueMicrotask(syncInputCaretToSentinelEnd);
        return;
      }

      const nativeEvent = event.nativeEvent as Event & { inputType?: string };
      const inputType = nativeEvent.inputType ?? "";

      if (inputType === "insertFromPaste" || inputType === "insertFromDrop") {
        onPasteBlockedRef.current();
        queueMicrotask(syncInputCaretToSentinelEnd);
        return;
      }

      const rawValue = event.target.value;
      if (rawValue === INPUT_SENTINEL) {
        return;
      }

      if (
        rawValue.length < INPUT_SENTINEL.length ||
        inputType === "deleteContentBackward" ||
        inputType === "deleteWordBackward"
      ) {
        onKeystrokeRef.current("Backspace", now);
        queueMicrotask(syncInputCaretToSentinelEnd);
        return;
      }

      const inserted = rawValue.replaceAll(INPUT_SENTINEL, "");
      for (const char of Array.from(inserted)) {
        if (isHandledTypingKey(char)) {
          onKeystrokeRef.current(char, now);
        }
      }

      queueMicrotask(syncInputCaretToSentinelEnd);
    },
    [syncInputCaretToSentinelEnd],
  );

  const caretTransitionClass = smoothCaret
    ? "transition-all duration-100 ease-out"
    : "";

  return (
    <div
      onClick={focusTypingInput}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleContainerDrop}
      className={`relative cursor-text select-none rounded-xl border bg-[var(--surface)] p-6 transition-colors sm:p-8 ${
        isFocused && !disabled
          ? "border-[var(--accent)]/40"
          : "border-[var(--border)]"
      }`}
    >
      <input
        ref={inputRef}
        type="text"
        value={INPUT_SENTINEL}
        disabled={disabled}
        onChange={handleInputChange}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onDrop={handleDrop}
        onFocus={() => {
          setIsFocused(true);
          syncInputCaretToSentinelEnd();
          onInputFocusRef.current?.();
        }}
        onBlur={() => setIsFocused(false)}
        aria-label="Typing sprint input"
        aria-busy={ariaBusy ? "true" : undefined}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        className="sr-only"
      />

      {headerSlot}

      {prompt ? (
        <div
          aria-label="Typing prompt"
          className="flex flex-wrap gap-x-[0.55em] gap-y-[0.35em] tracking-[0.01em]"
          style={{
            fontFamily: "var(--font-typing)",
            fontSize: "var(--typing-font-size)",
            lineHeight: "var(--typing-line-height)",
          }}
        >
          {typingState.words.map((targetWord, wordIndex) => {
            const isCompleted = wordIndex < typingState.currentWordIndex;
            const isActive = wordIndex === typingState.currentWordIndex;
            const wordState = isCompleted
              ? "completed"
              : isActive
                ? "active"
                : "pending";

            const typed = isCompleted
              ? (typingState.completedInputs[wordIndex] ?? "")
              : isActive
                ? typingState.currentInput
                : "";

            const extraChars =
              typed.length > targetWord.length
                ? typed.slice(targetWord.length)
                : "";

            const hasCompletedError = isCompleted && typed !== targetWord;
            const caretAtWordEnd =
              !disabled && isActive && typed.length >= targetWord.length;

            return (
              <span
                key={`${prompt.seed}-${wordIndex}`}
                data-word-index={wordIndex}
                data-word-state={wordState}
                data-word-error={hasCompletedError ? "true" : undefined}
                className={`relative inline-flex items-baseline border-b ${
                  hasCompletedError
                    ? "border-[var(--error)]/60"
                    : "border-transparent"
                }`}
              >
                {Array.from(targetWord).map((expectedChar, charIndex) => {
                  let charState: "pending" | "correct" | "error" = "pending";
                  if (charIndex < typed.length) {
                    charState =
                      typed[charIndex] === expectedChar ? "correct" : "error";
                  } else if (isCompleted) {
                    charState = "error";
                  }

                  const isCaretTarget =
                    !disabled && isActive && charIndex === typed.length;

                  const stateColorClass =
                    charState === "correct"
                      ? "text-[var(--text)]"
                      : charState === "error"
                        ? "text-[var(--error)]"
                        : "text-[var(--muted)]";

                  const blockCaretClass =
                    isCaretTarget && caretStyle === "block"
                      ? `rounded-[2px] bg-[var(--caret)] !text-[var(--bg)] ${caretTransitionClass}`
                      : "";

                  return (
                    <span
                      key={charIndex}
                      data-char-index={charIndex}
                      data-char-state={charState}
                      data-caret-active={isCaretTarget ? "true" : undefined}
                      className={`relative inline-block ${stateColorClass} ${blockCaretClass}`}
                    >
                      {isCaretTarget && caretStyle === "bar" ? (
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none absolute -left-[1px] top-[0.15em] bottom-[0.15em] w-[2px] rounded-full bg-[var(--caret)] ${caretTransitionClass} ${
                            pulseIdleCaret && typingState.status === "idle"
                              ? "animate-pulse"
                              : ""
                          }`}
                        />
                      ) : null}
                      {isCaretTarget && caretStyle === "underline" ? (
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-[var(--caret)] ${caretTransitionClass}`}
                        />
                      ) : null}
                      {renderRivalMarkers?.(wordIndex, charIndex)}
                      {expectedChar}
                    </span>
                  );
                })}

                {extraChars.length > 0
                  ? Array.from(extraChars).map((extraChar, extraIdx) => (
                      <span
                        key={`extra-${extraIdx}`}
                        data-char-index={targetWord.length + extraIdx}
                        data-char-state="extra"
                        className="inline-block text-[var(--error)] opacity-80"
                      >
                        {extraChar}
                      </span>
                    ))
                  : null}

                {caretAtWordEnd ? (
                  <span
                    aria-hidden="true"
                    data-caret-active="true"
                    className={`pointer-events-none absolute left-full ml-[1px] ${caretTransitionClass} ${
                      caretStyle === "block"
                        ? "top-[0.15em] bottom-[0.15em] w-[0.45em] rounded-[2px] bg-[var(--caret)]/80"
                        : caretStyle === "underline"
                          ? "bottom-0 h-[2px] w-[0.45em] bg-[var(--caret)]"
                          : "top-[0.15em] bottom-[0.15em] w-[2px] rounded-full bg-[var(--caret)]"
                    }`}
                  />
                ) : null}
              </span>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-[var(--muted)]">
          Preparing sprint passage…
        </p>
      )}

      {prompt?.attribution ? (
        <p className="mt-5 text-right text-xs italic text-[var(--muted)]">
          — {prompt.attribution}
        </p>
      ) : null}

      {!disabled && !isFocused ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-2.5 flex justify-center px-4">
          <span className="rounded-full border border-[var(--border)] bg-[var(--surface-alt)]/95 px-3 py-1 text-xs text-[var(--muted)] shadow-sm">
            Click the prompt to resume typing
          </span>
        </div>
      ) : null}
    </div>
  );
}
