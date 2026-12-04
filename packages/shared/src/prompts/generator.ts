import type { Difficulty } from "../schemas/telemetry";
import { mulberry32 } from "./prng";
import {
  EASY_WORDS,
  HARD_PASSAGES,
  MEDIUM_WORDS,
  PROMPT_BANK_VERSION,
} from "./word-banks";

export type GeneratedPrompt = {
  difficulty: Difficulty;
  seed: number;
  bankVersion: number;
  words: string[];
  text: string;
  attribution?: string;
};

const EASY_WORD_COUNT = 30;
const MEDIUM_WORD_COUNT = 45;
const MEDIUM_MIN_SENTENCE_WORDS = 6;
const MEDIUM_MAX_SENTENCE_WORDS = 10;
const MEDIUM_COMMA_PROBABILITY = 0.45;
const MEDIUM_QUESTION_PROBABILITY = 0.2;

function getAt<T>(items: readonly T[], index: number): T {
  const value = items[index];
  if (value === undefined) {
    throw new RangeError(
      `Index ${index} out of bounds for collection of length ${items.length}`,
    );
  }
  return value;
}

function capitalize(word: string): string {
  const first = word.charAt(0);
  return first.toUpperCase() + word.slice(1);
}

function sampleWordsWithoutConsecutiveDuplicates(
  bank: readonly string[],
  count: number,
  rng: () => number,
): string[] {
  const words: string[] = [];
  let prevIndex = -1;

  for (let i = 0; i < count; i += 1) {
    let index: number;
    if (prevIndex === -1) {
      index = Math.floor(rng() * bank.length);
    } else {
      const offset = 1 + Math.floor(rng() * (bank.length - 1));
      index = (prevIndex + offset) % bank.length;
    }
    words.push(getAt(bank, index));
    prevIndex = index;
  }

  return words;
}

function generateEasyPrompt(normalizedSeed: number): GeneratedPrompt {
  const rng = mulberry32(normalizedSeed);
  const words = sampleWordsWithoutConsecutiveDuplicates(
    EASY_WORDS,
    EASY_WORD_COUNT,
    rng,
  );

  return {
    difficulty: "easy",
    seed: normalizedSeed,
    bankVersion: PROMPT_BANK_VERSION,
    words,
    text: words.join(" "),
  };
}

function generateMediumPrompt(normalizedSeed: number): GeneratedPrompt {
  const rng = mulberry32(normalizedSeed);
  const baseWords = sampleWordsWithoutConsecutiveDuplicates(
    MEDIUM_WORDS,
    MEDIUM_WORD_COUNT,
    rng,
  );

  const formattedWords: string[] = [];
  let cursor = 0;

  while (cursor < baseWords.length) {
    const remaining = baseWords.length - cursor;
    const validLengths: number[] = [];

    for (
      let len = MEDIUM_MIN_SENTENCE_WORDS;
      len <= MEDIUM_MAX_SENTENCE_WORDS;
      len += 1
    ) {
      const nextRemaining = remaining - len;
      if (
        nextRemaining === 0 ||
        (nextRemaining >= MEDIUM_MIN_SENTENCE_WORDS && nextRemaining !== 11)
      ) {
        validLengths.push(len);
      }
    }

    const sentenceLen = getAt(
      validLengths,
      Math.floor(rng() * validLengths.length),
    );

    const commaIndex =
      sentenceLen >= 7 && rng() < MEDIUM_COMMA_PROBABILITY
        ? 2 + Math.floor(rng() * (sentenceLen - 4))
        : -1;
    const terminalMark = rng() < MEDIUM_QUESTION_PROBABILITY ? "?" : ".";

    for (let i = 0; i < sentenceLen; i += 1) {
      let token = getAt(baseWords, cursor + i);
      if (i === 0) {
        token = capitalize(token);
      }
      if (i === commaIndex) {
        token = `${token},`;
      } else if (i === sentenceLen - 1) {
        token = `${token}${terminalMark}`;
      }
      formattedWords.push(token);
    }

    cursor += sentenceLen;
  }

  return {
    difficulty: "medium",
    seed: normalizedSeed,
    bankVersion: PROMPT_BANK_VERSION,
    words: formattedWords,
    text: formattedWords.join(" "),
  };
}

function generateHardPrompt(normalizedSeed: number): GeneratedPrompt {
  const passage = getAt(HARD_PASSAGES, normalizedSeed % HARD_PASSAGES.length);
  const words = passage.text.split(" ");

  return {
    difficulty: "hard",
    seed: normalizedSeed,
    bankVersion: PROMPT_BANK_VERSION,
    words,
    text: passage.text,
    attribution: passage.attribution,
  };
}

/**
 * Generates a deterministic typing prompt from `(difficulty, seed)`.
 * Both server and clients reconstruct the exact same prompt character-for-character.
 */
export function generatePrompt(
  difficulty: Difficulty,
  seed: number,
): GeneratedPrompt {
  const normalizedSeed = seed >>> 0;

  switch (difficulty) {
    case "easy":
      return generateEasyPrompt(normalizedSeed);
    case "medium":
      return generateMediumPrompt(normalizedSeed);
    case "hard":
      return generateHardPrompt(normalizedSeed);
  }
}
