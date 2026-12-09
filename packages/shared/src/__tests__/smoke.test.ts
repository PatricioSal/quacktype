import { describe, expect, it } from "vitest";
import {
  BUILT_IN_LAYOUT_PRESETS,
  createSignedToken,
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_VISUAL_SETTINGS,
  LeaderboardEntryDtoSchema,
  LeaderboardQuerySchema,
  LeaderboardResponseSchema,
  MatchModeSchema,
  PersonalBestDtoSchema,
  PreferencesResponseSchema,
  PreferencesUpdateRequestSchema,
  ProfileResponseSchema,
  RecentMatchDtoSchema,
  RoomTypeSchema,
  SHARED_VERSION,
  signHmacSha256,
  SinglePlayerBeginRequestSchema,
  SinglePlayerBeginResponseSchema,
  SinglePlayerBeginTokenPayloadSchema,
  SinglePlayerFinishRequestSchema,
  SinglePlayerFinishResponseSchema,
  SinglePlayerStartRequestSchema,
  SinglePlayerStartResponseSchema,
  SinglePlayerTokenPayloadSchema,
  THEMES,
  UserStatsDtoSchema,
  verifyHmacSha256,
  verifySignedToken,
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
  });

  it("exports Phase 2 crypto helpers and API schemas from root index", () => {
    expect(typeof signHmacSha256).toBe("function");
    expect(typeof verifyHmacSha256).toBe("function");
    expect(typeof createSignedToken).toBe("function");
    expect(typeof verifySignedToken).toBe("function");

    expect(RoomTypeSchema).toBeDefined();
    expect(MatchModeSchema).toBeDefined();
    expect(SinglePlayerStartRequestSchema).toBeDefined();
    expect(SinglePlayerBeginRequestSchema).toBeDefined();
    expect(SinglePlayerBeginResponseSchema).toBeDefined();
    expect(SinglePlayerBeginTokenPayloadSchema).toBeDefined();
    expect(SinglePlayerTokenPayloadSchema).toBeDefined();
    expect(SinglePlayerStartResponseSchema).toBeDefined();
    expect(SinglePlayerFinishRequestSchema).toBeDefined();
    expect(SinglePlayerFinishResponseSchema).toBeDefined();
    expect(LeaderboardQuerySchema).toBeDefined();
    expect(LeaderboardEntryDtoSchema).toBeDefined();
    expect(LeaderboardResponseSchema).toBeDefined();
    expect(PreferencesUpdateRequestSchema).toBeDefined();
    expect(PreferencesResponseSchema).toBeDefined();
    expect(RecentMatchDtoSchema).toBeDefined();
    expect(PersonalBestDtoSchema).toBeDefined();
    expect(UserStatsDtoSchema).toBeDefined();
    expect(ProfileResponseSchema).toBeDefined();
  });
});
