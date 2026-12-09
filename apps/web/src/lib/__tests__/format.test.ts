import { describe, expect, it } from "vitest";
import {
  DIFFICULTY_OPTIONS,
  MODE_OPTIONS,
  formatAccuracy,
  formatDate,
  formatDurationSeconds,
  formatWpm,
  getDifficultyLabel,
  getModeLabel,
} from "@/lib/format";

describe("format helpers", () => {
  it("formats WPM tenths, accuracy basis points, and duration ms", () => {
    expect(formatWpm(0)).toBe("0.0");
    expect(formatWpm(1124)).toBe("112.4");
    expect(formatAccuracy(10_000)).toBe("100.0%");
    expect(formatAccuracy(9850)).toBe("98.5%");
    expect(formatDurationSeconds(18_400)).toBe("18.4s");
    expect(formatDurationSeconds(4_200)).toBe("4.2s");
  });

  it("formats valid ISO dates and falls back to em-dash on invalid inputs", () => {
    expect(formatDate("2026-12-05T14:00:00.000Z")).toBe("Dec 5, 2026");
    expect(formatDate("not-a-date")).toBe("—");
    expect(formatDate("")).toBe("—");
  });

  it("exposes difficulty and mode options and label helpers", () => {
    expect(DIFFICULTY_OPTIONS.map((item) => item.id)).toEqual([
      "easy",
      "medium",
      "hard",
    ]);
    expect(DIFFICULTY_OPTIONS.map((item) => item.hint)).toEqual([
      "30 words",
      "45 words",
      "Passage",
    ]);
    expect(MODE_OPTIONS.map((item) => item.id)).toEqual([
      "single",
      "multiplayer",
    ]);

    expect(getDifficultyLabel("easy")).toBe("Easy");
    expect(getDifficultyLabel("medium")).toBe("Medium");
    expect(getDifficultyLabel("hard")).toBe("Hard");
    expect(getModeLabel("single")).toBe("Solo");
    expect(getModeLabel("multiplayer")).toBe("Multiplayer");
  });
});
