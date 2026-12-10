import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyKeystroke,
  createTypingState,
  type GeneratedPrompt,
  type VisualSettings,
} from "@typing-game/shared";
import { TypingPrompt } from "../TypingPrompt";

const TEST_PROMPT: GeneratedPrompt = {
  difficulty: "easy",
  seed: 4242,
  bankVersion: 1,
  words: ["duck", "pond", "swim"],
  text: "duck pond swim",
};

function typeSequence(keys: string, mode: "free_flow" | "strict_word_lock" = "free_flow") {
  let state = createTypingState(TEST_PROMPT.text, mode);
  let timestamp = 1_000;
  for (const key of keys) {
    state = applyKeystroke(state, { key, timestampMs: timestamp });
    timestamp += 50;
  }
  return state;
}

describe("TypingPrompt", () => {
  afterEach(() => {
    cleanup();
  });

  it.each<VisualSettings["caretStyle"]>(["bar", "block", "underline"])(
    "renders the end-of-word %s caret out of flow so word width does not expand",
    (caretStyle) => {
      const state = typeSequence("duck");
      render(
        <TypingPrompt
          prompt={TEST_PROMPT}
          typingState={state}
          caretStyle={caretStyle}
          smoothCaret={true}
          onKeystroke={vi.fn()}
          onPasteBlocked={vi.fn()}
        />,
      );

      const promptEl = screen.getByLabelText("Typing prompt");
      const firstWord = promptEl.querySelector('[data-word-index="0"]');
      expect(firstWord).not.toBeNull();

      const caretEl = firstWord?.querySelector('[data-caret-active="true"]');
      expect(caretEl).not.toBeNull();
      expect(caretEl).toHaveClass("absolute", "pointer-events-none");
      expect(caretEl).not.toHaveClass("inline-block");
    },
  );

  it("renders mid-word underline caret as an out-of-flow child span without border-b-2 on the character", () => {
    const state = typeSequence("du");
    render(
      <TypingPrompt
        prompt={TEST_PROMPT}
        typingState={state}
        caretStyle="underline"
        smoothCaret={true}
        onKeystroke={vi.fn()}
        onPasteBlocked={vi.fn()}
      />,
    );

    const promptEl = screen.getByLabelText("Typing prompt");
    const activeChar = promptEl.querySelector(
      '[data-word-index="0"] [data-char-index="2"]',
    );
    expect(activeChar).toHaveAttribute("data-caret-active", "true");
    expect(activeChar).not.toHaveClass("border-b-2");

    const underlineOverlay = activeChar?.querySelector("span");
    expect(underlineOverlay).not.toBeNull();
    expect(underlineOverlay).toHaveClass("absolute", "pointer-events-none");
  });

  it("reserves border-b on both clean and errored words so height does not shift on completion", () => {
    // Word 0 completed with typo ("duxk "), word 1 completed cleanly ("pond "), word 2 pending.
    const state = typeSequence("duxk pond ");
    render(
      <TypingPrompt
        prompt={TEST_PROMPT}
        typingState={state}
        caretStyle="bar"
        smoothCaret={true}
        onKeystroke={vi.fn()}
        onPasteBlocked={vi.fn()}
      />,
    );

    const promptEl = screen.getByLabelText("Typing prompt");
    const erroredWord = promptEl.querySelector('[data-word-index="0"]');
    const cleanWord = promptEl.querySelector('[data-word-index="1"]');
    const activeWord = promptEl.querySelector('[data-word-index="2"]');

    expect(erroredWord).toHaveAttribute("data-word-error", "true");
    expect(erroredWord).toHaveClass("border-b", "border-[var(--error)]/60");

    expect(cleanWord).not.toHaveAttribute("data-word-error");
    expect(cleanWord).toHaveClass("border-b", "border-transparent");

    expect(activeWord).not.toHaveAttribute("data-word-error");
    expect(activeWord).toHaveClass("border-b", "border-transparent");
  });
});
