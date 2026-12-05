import { describe, expect, it } from "vitest";
import {
  EASY_WORDS,
  HARD_PASSAGES,
  MEDIUM_WORDS,
  PROMPT_BANK_VERSION,
  generatePrompt,
  mulberry32,
  type Difficulty,
  type GeneratedPrompt,
  type HardPassage,
} from "../../index";

const DIFFICULTIES: readonly Difficulty[] = ["easy", "medium", "hard"];
const LOWERCASE_WORD_RE = /^[a-z]+$/;

describe("mulberry32 PRNG", () => {
  it("produces deterministic sequences in [0, 1) for a given seed", () => {
    const a = mulberry32(123456);
    const b = mulberry32(123456);

    const seqA = Array.from({ length: 20 }, () => a());
    const seqB = Array.from({ length: 20 }, () => b());

    expect(seqA).toEqual(seqB);
    for (const value of seqA) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("normalizes boundary and negative seeds via unsigned 32-bit coercion", () => {
    const zeroA = mulberry32(0);
    const zeroB = mulberry32(0);
    expect(zeroA()).toBe(zeroB());

    const maxA = mulberry32(0xffffffff);
    const negOne = mulberry32(-1);
    expect(Array.from({ length: 10 }, () => maxA())).toEqual(
      Array.from({ length: 10 }, () => negOne()),
    );

    const negSeed = mulberry32(-42);
    const normalizedNegSeed = mulberry32(-42 >>> 0);
    expect(Array.from({ length: 10 }, () => negSeed())).toEqual(
      Array.from({ length: 10 }, () => normalizedNegSeed()),
    );
  });
});

describe("Curated word and passage banks", () => {
  it("exports PROMPT_BANK_VERSION as 1", () => {
    expect(PROMPT_BANK_VERSION).toBe(1);
  });

  it("EASY_WORDS has exactly 200 unique lowercase English words", () => {
    expect(EASY_WORDS).toHaveLength(200);
    const seen = new Set<string>();
    for (const word of EASY_WORDS) {
      expect(word).toMatch(LOWERCASE_WORD_RE);
      expect(seen.has(word)).toBe(false);
      seen.add(word);
    }
  });

  it("MEDIUM_WORDS has exactly 1,000 unique lowercase English words", () => {
    expect(MEDIUM_WORDS).toHaveLength(1000);
    const seen = new Set<string>();
    for (const word of MEDIUM_WORDS) {
      expect(word).toMatch(LOWERCASE_WORD_RE);
      expect(seen.has(word)).toBe(false);
      seen.add(word);
    }
  });

  it("HARD_PASSAGES has at least 100 unique well-formed 50-70 word passages", () => {
    expect(HARD_PASSAGES.length).toBeGreaterThanOrEqual(100);

    const ids = new Set<string>();
    const texts = new Set<string>();
    let passagesWithNumerals = 0;

    for (const passage of HARD_PASSAGES as readonly HardPassage[]) {
      expect(passage.id.trim().length).toBeGreaterThan(0);
      expect(ids.has(passage.id)).toBe(false);
      ids.add(passage.id);

      expect(passage.attribution.trim().length).toBeGreaterThan(0);
      expect(passage.attribution).toBe(passage.attribution.trim());

      expect(passage.text).toBe(passage.text.trim());
      expect(/\s{2,}/.test(passage.text)).toBe(false);
      expect(/[\r\n\t]/.test(passage.text)).toBe(false);
      expect(/[^\x20-\x7E]/.test(passage.text)).toBe(false);
      expect(texts.has(passage.text)).toBe(false);
      texts.add(passage.text);

      const words = passage.text.split(" ");
      expect(
        words.length,
        `Passage "${passage.id}" has ${words.length} words (expected 50-70)`,
      ).toBeGreaterThanOrEqual(50);
      expect(
        words.length,
        `Passage "${passage.id}" has ${words.length} words (expected 50-70)`,
      ).toBeLessThanOrEqual(70);

      if (/\d/.test(passage.text)) {
        passagesWithNumerals += 1;
      }
    }

    expect(passagesWithNumerals).toBeGreaterThan(0);
  });
});

describe("generatePrompt", () => {
  it("is deterministic across all difficulties and handles boundary seeds cleanly", () => {
    for (const difficulty of DIFFICULTIES) {
      const first: GeneratedPrompt = generatePrompt(difficulty, 123456);
      const second: GeneratedPrompt = generatePrompt(difficulty, 123456);
      expect(first).toEqual(second);
      expect(first.difficulty).toBe(difficulty);
      expect(first.bankVersion).toBe(PROMPT_BANK_VERSION);
      expect(first.text).toBe(first.words.join(" "));

      for (const boundarySeed of [0, 0xffffffff, -1, -999999]) {
        const a = generatePrompt(difficulty, boundarySeed);
        const b = generatePrompt(difficulty, boundarySeed);
        expect(a).toEqual(b);
        expect(a.seed).toBe(boundarySeed >>> 0);
        expect(a.words.length).toBeGreaterThan(0);
        expect(a.text).toBe(a.words.join(" "));
      }
    }
  });

  it("generates easy prompts with 30 lowercase words and no consecutive duplicates", () => {
    const easySet = new Set(EASY_WORDS);
    const seeds = [
      0,
      1,
      2,
      7,
      42,
      99,
      123456,
      987654,
      0x7fffffff,
      0xffffffff,
      ...Array.from({ length: 40 }, (_, i) => i * 7919 + 13),
    ];

    for (const seed of seeds) {
      const prompt = generatePrompt("easy", seed);
      expect(prompt.difficulty).toBe("easy");
      expect(prompt.bankVersion).toBe(PROMPT_BANK_VERSION);
      expect(prompt.words).toHaveLength(30);
      expect(prompt.text).toBe(prompt.words.join(" "));
      expect(prompt.attribution).toBeUndefined();

      for (let i = 0; i < prompt.words.length; i += 1) {
        const word = prompt.words[i]!;
        expect(word).toMatch(LOWERCASE_WORD_RE);
        expect(easySet.has(word)).toBe(true);
        if (i > 0) {
          expect(word).not.toBe(prompt.words[i - 1]);
        }
      }
    }
  });

  it("generates medium prompts with 45 words in 6-10 word punctuated pseudo-sentences", () => {
    const mediumSet = new Set(MEDIUM_WORDS);
    const seeds = [0, 1, 42, 123456, 555555, 0xffffffff];

    for (const seed of seeds) {
      const prompt = generatePrompt("medium", seed);
      expect(prompt.difficulty).toBe("medium");
      expect(prompt.bankVersion).toBe(PROMPT_BANK_VERSION);
      expect(prompt.words).toHaveLength(45);
      expect(prompt.text).toBe(prompt.words.join(" "));
      expect(prompt.attribution).toBeUndefined();

      const firstWord = prompt.words[0]!;
      const lastWord = prompt.words[prompt.words.length - 1]!;
      expect(firstWord).toMatch(/^[A-Z]/);
      expect(lastWord).toMatch(/[.?]$/);
      expect(prompt.text).toMatch(/[.,?]/);

      // Verify sentence structure: 6-10 words per pseudo-sentence, each starting uppercase
      const sentences: string[][] = [];
      let currentSentence: string[] = [];

      for (const word of prompt.words) {
        const baseWord = word.replace(/[.,?]$/, "").toLowerCase();
        expect(mediumSet.has(baseWord)).toBe(true);

        currentSentence.push(word);
        if (/[.?]$/.test(word)) {
          sentences.push(currentSentence);
          currentSentence = [];
        }
      }

      expect(currentSentence).toHaveLength(0);
      expect(sentences.length).toBeGreaterThanOrEqual(5);
      for (const sentence of sentences) {
        expect(sentence.length).toBeGreaterThanOrEqual(6);
        expect(sentence.length).toBeLessThanOrEqual(10);
        expect(sentence[0]).toMatch(/^[A-Z][a-z]+,?$/);
        expect(sentence[sentence.length - 1]).toMatch(/[.?]$/);
      }
    }
  });

  it("generates hard prompts deterministically from HARD_PASSAGES with attribution", () => {
    const seeds = [0, 1, 42, 123456, 0xffffffff, -5];

    for (const seed of seeds) {
      const prompt = generatePrompt("hard", seed);
      const expectedIndex = (seed >>> 0) % HARD_PASSAGES.length;
      const expectedPassage = HARD_PASSAGES[expectedIndex]!;

      expect(prompt.difficulty).toBe("hard");
      expect(prompt.bankVersion).toBe(PROMPT_BANK_VERSION);
      expect(prompt.text).toBe(expectedPassage.text);
      expect(prompt.text).toBe(prompt.words.join(" "));
      expect(prompt.words.length).toBeGreaterThanOrEqual(50);
      expect(prompt.words.length).toBeLessThanOrEqual(70);
      expect(prompt.attribution).toBe(expectedPassage.attribution);
      expect(prompt.attribution!.length).toBeGreaterThan(0);
    }
  });
});
