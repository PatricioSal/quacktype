import { describe, expect, it } from "vitest";
import { SHARED_VERSION } from "../index";

describe("@typing-game/shared", () => {
  it("exports SHARED_VERSION", () => {
    expect(SHARED_VERSION).toBe("0.1.0");
  });
});
