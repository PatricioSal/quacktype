import { describe, expect, it } from "vitest";
import {
  BUILT_IN_LAYOUT_PRESETS,
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_VISUAL_SETTINGS,
  MatchResultSchema,
  SHARED_VERSION,
  THEMES,
  VisualSettingsSchema,
} from "../index";

describe("@typing-game/shared", () => {
  it("exports SHARED_VERSION and schema entrypoints", () => {
    expect(SHARED_VERSION).toBe("0.1.0");
    expect(VisualSettingsSchema.parse(DEFAULT_VISUAL_SETTINGS)).toEqual(
      DEFAULT_VISUAL_SETTINGS,
    );
    expect(BUILT_IN_LAYOUT_PRESETS.minimal).toEqual(DEFAULT_LAYOUT_CONFIG);
    expect(Object.keys(THEMES)).toHaveLength(5);
    expect(MatchResultSchema).toBeDefined();
  });
});
