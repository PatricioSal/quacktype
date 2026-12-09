import { describe, expect, it } from "vitest";
import {
  DEFAULT_DUCK_COSMETICS,
  DEFAULT_LAYOUT_CONFIG,
  DEFAULT_VISUAL_SETTINGS,
} from "../settings";
import {
  FriendRelationshipResponseSchema,
  FriendRelationshipStatusSchema,
  FriendRequestCreateSchema,
  FriendRequestDtoSchema,
  FriendRequestUpdateSchema,
  FriendsListResponseSchema,
  FriendshipStatusSchema,
  FriendSummaryDtoSchema,
  LeaderboardEntryDtoSchema,
  LeaderboardQuerySchema,
  LeaderboardResponseSchema,
  MatchModeSchema,
  PersonalBestDtoSchema,
  PlayerSearchQuerySchema,
  PlayerSearchResponseSchema,
  PlayerSearchResultDtoSchema,
  PreferencesResponseSchema,
  PreferencesUpdateRequestSchema,
  ProfileResponseSchema,
  PublicPlayerIdSchema,
  PublicPlayerProfileResponseSchema,
  PublicRecentMatchDtoSchema,
  RecentMatchDtoSchema,
  RoomTypeSchema,
  SinglePlayerBeginRequestSchema,
  SinglePlayerBeginResponseSchema,
  SinglePlayerBeginTokenPayloadSchema,
  SinglePlayerFinishRequestSchema,
  SinglePlayerFinishResponseSchema,
  SinglePlayerStartRequestSchema,
  SinglePlayerStartResponseSchema,
  SinglePlayerTokenPayloadSchema,
  UserStatsDtoSchema,
} from "../api";

describe("Phase 2 API Schemas", () => {
  it("validates RoomTypeSchema and MatchModeSchema", () => {
    expect(RoomTypeSchema.parse("solo")).toBe("solo");
    expect(RoomTypeSchema.parse("public")).toBe("public");
    expect(RoomTypeSchema.parse("private")).toBe("private");
    expect(RoomTypeSchema.safeParse("ranked").success).toBe(false);

    expect(MatchModeSchema.parse("single")).toBe("single");
    expect(MatchModeSchema.parse("multiplayer")).toBe("multiplayer");
    expect(MatchModeSchema.safeParse("coop").success).toBe(false);
  });

  it("validates SinglePlayerStartRequestSchema and SinglePlayerStartResponseSchema", () => {
    expect(SinglePlayerStartRequestSchema.parse({ difficulty: "easy" })).toEqual({
      difficulty: "easy",
    });
    expect(
      SinglePlayerStartRequestSchema.safeParse({ difficulty: "insane" }).success,
    ).toBe(false);

    const startRes = {
      token: "eyJzZXNzaW9uSWQiOiIxIn0.abcdef",
      sessionId: "550e8400-e29b-41d4-a716-446655440000",
      difficulty: "medium" as const,
      promptSeed: 42,
      issuedAt: 1733400000000,
    };
    expect(SinglePlayerStartResponseSchema.parse(startRes)).toEqual(startRes);
  });

  it("validates SinglePlayerTokenPayloadSchema", () => {
    const valid = {
      sessionId: "550e8400-e29b-41d4-a716-446655440000",
      userId: "user_123",
      difficulty: "hard" as const,
      promptSeed: 98765,
      issuedAt: 1733400000000,
    };
    expect(SinglePlayerTokenPayloadSchema.parse(valid)).toEqual(valid);

    expect(
      SinglePlayerTokenPayloadSchema.safeParse({
        ...valid,
        sessionId: "not-a-uuid",
      }).success,
    ).toBe(false);

    expect(
      SinglePlayerTokenPayloadSchema.safeParse({
        ...valid,
        userId: "",
      }).success,
    ).toBe(false);

    expect(
      SinglePlayerTokenPayloadSchema.safeParse({
        ...valid,
        promptSeed: -1,
      }).success,
    ).toBe(false);

    expect(
      SinglePlayerTokenPayloadSchema.safeParse({
        ...valid,
        issuedAt: 12.5,
      }).success,
    ).toBe(false);
  });

  it("validates SinglePlayerBeginRequestSchema, SinglePlayerBeginTokenPayloadSchema, and SinglePlayerBeginResponseSchema", () => {
    expect(
      SinglePlayerBeginRequestSchema.parse({ token: "signed.start.token" }),
    ).toEqual({ token: "signed.start.token" });
    expect(SinglePlayerBeginRequestSchema.safeParse({ token: "" }).success).toBe(
      false,
    );

    const beginPayload = {
      sessionId: "550e8400-e29b-41d4-a716-446655440000",
      userId: "user_123",
      beganAt: 1733400005000,
    };
    expect(SinglePlayerBeginTokenPayloadSchema.parse(beginPayload)).toEqual(
      beginPayload,
    );
    expect(
      SinglePlayerBeginTokenPayloadSchema.safeParse({
        ...beginPayload,
        sessionId: "not-a-uuid",
      }).success,
    ).toBe(false);
    expect(
      SinglePlayerBeginTokenPayloadSchema.safeParse({
        ...beginPayload,
        beganAt: -1,
      }).success,
    ).toBe(false);

    expect(
      SinglePlayerBeginResponseSchema.parse({
        beginToken: "signed.begin.token",
      }),
    ).toEqual({ beginToken: "signed.begin.token" });
    expect(
      SinglePlayerBeginResponseSchema.safeParse({ beginToken: "" }).success,
    ).toBe(false);
  });

  it("validates SinglePlayerFinishRequestSchema and SinglePlayerFinishResponseSchema", () => {
    const validFinish = {
      token: "signed.token",
      beginToken: "signed.begin.token",
      correctChars: 145,
      totalTypedChars: 150,
      correctKeystrokes: 148,
      totalKeystrokes: 153,
      clientDurationMs: 18500,
      telemetrySummary: {
        meanIkiMs: 120.4,
        stdDevIkiMs: 18.2,
        pasteBlockedCount: 0,
      },
    };
    expect(SinglePlayerFinishRequestSchema.parse(validFinish)).toEqual(
      validFinish,
    );

    const withoutTelemetry = {
      token: "signed.token",
      beginToken: "signed.begin.token",
      correctChars: 0,
      totalTypedChars: 0,
      correctKeystrokes: 0,
      totalKeystrokes: 0,
      clientDurationMs: 0,
    };
    expect(SinglePlayerFinishRequestSchema.parse(withoutTelemetry)).toEqual(
      withoutTelemetry,
    );

    expect(
      SinglePlayerFinishRequestSchema.safeParse({
        token: "signed.token",
        correctChars: 0,
        totalTypedChars: 0,
        correctKeystrokes: 0,
        totalKeystrokes: 0,
        clientDurationMs: 0,
      }).success,
    ).toBe(false);

    expect(
      SinglePlayerFinishRequestSchema.safeParse({
        ...withoutTelemetry,
        correctChars: -1,
      }).success,
    ).toBe(false);

    expect(
      SinglePlayerFinishRequestSchema.safeParse({
        ...withoutTelemetry,
        clientDurationMs: 100.5,
      }).success,
    ).toBe(false);

    const validRes = {
      settled: true,
      alreadySettled: false,
      matchId: "550e8400-e29b-41d4-a716-446655440000",
      isNewPersonalBest: true,
      isRanked: true,
      flagged: false,
      flagReason: null,
      wpmTenths: 942,
      grossWpmTenths: 973,
      accuracyBps: 9673,
    };
    expect(SinglePlayerFinishResponseSchema.parse(validRes)).toEqual(validRes);

    expect(
      SinglePlayerFinishResponseSchema.safeParse({
        ...validRes,
        accuracyBps: 10001,
      }).success,
    ).toBe(false);
  });

  it("validates LeaderboardQuerySchema defaults, coercion, and bounds", () => {
    expect(LeaderboardQuerySchema.parse({})).toEqual({
      difficulty: "easy",
      mode: "single",
      limit: 50,
    });

    expect(
      LeaderboardQuerySchema.parse({
        difficulty: "hard",
        mode: "multiplayer",
        limit: "25",
      }),
    ).toEqual({
      difficulty: "hard",
      mode: "multiplayer",
      limit: 25,
    });

    expect(LeaderboardQuerySchema.safeParse({ limit: 101 }).success).toBe(
      false,
    );
    expect(LeaderboardQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(LeaderboardQuerySchema.safeParse({ limit: -5 }).success).toBe(false);
    expect(LeaderboardQuerySchema.safeParse({ limit: "abc" }).success).toBe(
      false,
    );
  });

  it("validates LeaderboardEntryDtoSchema and LeaderboardResponseSchema", () => {
    const entry = LeaderboardEntryDtoSchema.parse({
      rank: 1,
      userId: "user_1",
      displayName: "SpeedyFox",
      image: null,
      bestWpmTenths: 1245,
      accuracyBps: 9850,
      achievedAt: "2026-12-05T12:00:00.000Z",
    });

    expect(
      LeaderboardResponseSchema.parse({
        difficulty: "easy",
        mode: "single",
        entries: [entry],
        totalPlayers: 1,
        currentUserRank: 1,
        currentUserEntry: entry,
      }),
    ).toBeDefined();

    expect(
      LeaderboardEntryDtoSchema.safeParse({ ...entry, rank: 0 }).success,
    ).toBe(false);
  });

  it("validates PreferencesUpdateRequestSchema and PreferencesResponseSchema", () => {
    const validUpdate = {
      visualSettings: DEFAULT_VISUAL_SETTINGS,
      activeLayout: DEFAULT_LAYOUT_CONFIG,
      displayName: "  ProTyper_1 ",
    };
    const parsed = PreferencesUpdateRequestSchema.parse(validUpdate);
    expect(parsed.displayName).toBe("ProTyper_1");
    expect("customPresets" in PreferencesUpdateRequestSchema.shape).toBe(false);
    expect("customPresets" in PreferencesResponseSchema.shape).toBe(false);

    expect(
      PreferencesUpdateRequestSchema.safeParse({ displayName: "x" }).success,
    ).toBe(false);
    expect(
      PreferencesUpdateRequestSchema.safeParse({ displayName: "bad<name>" })
        .success,
    ).toBe(false);

    expect(
      PreferencesResponseSchema.parse({
        visualSettings: DEFAULT_VISUAL_SETTINGS,
        activeLayout: DEFAULT_LAYOUT_CONFIG,
        displayName: "ProTyper_1",
        plan: "free",
        role: "user",
      }),
    ).toMatchObject({ plan: "free", role: "user" });

    expect(
      PreferencesResponseSchema.safeParse({
        visualSettings: DEFAULT_VISUAL_SETTINGS,
        activeLayout: DEFAULT_LAYOUT_CONFIG,
        displayName: "ProTyper_1",
        plan: "free",
        role: "superadmin",
      }).success,
    ).toBe(false);
  });

  it("validates ProfileResponseSchema and nested DTOs", () => {
    const stats = UserStatsDtoSchema.parse({
      gamesPlayed: 12,
      multiplayerWins: 3,
      totalWordsTyped: 540,
      avgWpmTenths: 865,
    });

    const pb = PersonalBestDtoSchema.parse({
      difficulty: "medium",
      mode: "single",
      bestWpmTenths: 1024,
      accuracyBps: 9720,
      achievedAt: "2026-12-05T10:00:00.000Z",
    });

    const recent = RecentMatchDtoSchema.parse({
      id: "match_1",
      mode: "multiplayer",
      roomType: "public",
      difficulty: "medium",
      isRanked: true,
      wpmTenths: 990,
      grossWpmTenths: 1010,
      accuracyBps: 9800,
      durationMs: 26500,
      placement: 1,
      playerCount: 4,
      flagged: false,
      createdAt: "2026-12-05T11:00:00.000Z",
    });

    const profile = {
      user: {
        id: "user_1",
        email: "typer@example.com",
        displayName: "SpeedyFox",
        image: "https://example.com/avatar.png",
        plan: "pro" as const,
        role: "admin" as const,
      },
      stats,
      personalBests: [pb],
      recentMatches: [recent],
    };

    expect(ProfileResponseSchema.parse(profile)).toEqual(profile);

    expect(
      ProfileResponseSchema.safeParse({
        ...profile,
        user: { ...profile.user, email: "not-an-email" },
      }).success,
    ).toBe(false);

    expect(
      RecentMatchDtoSchema.safeParse({
        ...recent,
        placement: 0,
      }).success,
    ).toBe(false);
  });

  it("validates public player schemas, profilePublic flags, and rejects email/invalid search queries", () => {
    expect(
      PreferencesUpdateRequestSchema.parse({ profilePublic: false }),
    ).toEqual({ profilePublic: false });

    expect(
      PreferencesResponseSchema.parse({
        visualSettings: DEFAULT_VISUAL_SETTINGS,
        activeLayout: DEFAULT_LAYOUT_CONFIG,
        displayName: "ProTyper_1",
        plan: "free",
        role: "user",
        profilePublic: false,
      }),
    ).toMatchObject({ profilePublic: false });

    expect(
      ProfileResponseSchema.parse({
        user: {
          id: "user_1",
          email: "typer@example.com",
          displayName: "SpeedyFox",
          image: null,
          plan: "free",
          role: "user",
          profilePublic: true,
        },
        stats: {
          gamesPlayed: 0,
          multiplayerWins: 0,
          totalWordsTyped: 0,
          avgWpmTenths: 0,
        },
        personalBests: [],
        recentMatches: [],
      }),
    ).toMatchObject({ user: { profilePublic: true } });

    expect(PublicPlayerIdSchema.parse("user_123-ABC")).toBe("user_123-ABC");
    expect(PublicPlayerIdSchema.safeParse("user/123").success).toBe(false);
    expect(PublicPlayerIdSchema.safeParse("a@b.com").success).toBe(false);
    expect(PublicPlayerIdSchema.safeParse("").success).toBe(false);

    const publicMatch = PublicRecentMatchDtoSchema.parse({
      mode: "multiplayer",
      difficulty: "easy",
      isRanked: true,
      wpmTenths: 1012,
      grossWpmTenths: 1030,
      accuracyBps: 9810,
      durationMs: 18500,
      placement: 1,
      playerCount: 3,
      createdAt: "2026-12-09T10:00:00.000Z",
    });
    expect("id" in PublicRecentMatchDtoSchema.shape).toBe(false);
    expect("roomType" in PublicRecentMatchDtoSchema.shape).toBe(false);
    expect("flagged" in PublicRecentMatchDtoSchema.shape).toBe(false);

    const publicProfile = PublicPlayerProfileResponseSchema.parse({
      player: {
        id: "user_1",
        displayName: "SpeedyFox",
        duck: DEFAULT_DUCK_COSMETICS,
        memberSince: "2026-12",
      },
      stats: {
        gamesPlayed: 5,
        multiplayerWins: 1,
        totalWordsTyped: 200,
        avgWpmTenths: 950,
      },
      personalBests: [],
      recentMatches: [publicMatch],
    });
    expect(publicProfile.player.memberSince).toBe("2026-12");
    expect("email" in PublicPlayerProfileResponseSchema.shape.player.shape).toBe(
      false,
    );
    expect("plan" in PublicPlayerProfileResponseSchema.shape.player.shape).toBe(
      false,
    );

    expect(
      PublicPlayerProfileResponseSchema.safeParse({
        ...publicProfile,
        player: { ...publicProfile.player, memberSince: "2026-12-09" },
      }).success,
    ).toBe(false);

    expect(PlayerSearchQuerySchema.parse({ q: "  Duck_1  " })).toEqual({
      q: "Duck_1",
      limit: 10,
    });
    expect(PlayerSearchQuerySchema.safeParse({ q: "a" }).success).toBe(false);
    expect(PlayerSearchQuerySchema.safeParse({ q: "a".repeat(21) }).success).toBe(
      false,
    );
    expect(
      PlayerSearchQuerySchema.safeParse({ q: "ada@example.com" }).success,
    ).toBe(false);
    expect(
      PlayerSearchQuerySchema.safeParse({ q: "ada.lovelace" }).success,
    ).toBe(false);
    expect(
      PlayerSearchQuerySchema.safeParse({ q: "Ada", limit: 21 }).success,
    ).toBe(false);

    const searchResult = PlayerSearchResultDtoSchema.parse({
      id: "user_1",
      displayName: "SpeedyFox",
      duck: DEFAULT_DUCK_COSMETICS,
      gamesPlayed: 5,
      avgWpmTenths: 950,
      bestWpmTenths: null,
    });
    expect(
      PlayerSearchResponseSchema.parse({
        query: "Speedy",
        players: [searchResult],
      }),
    ).toBeDefined();
  });

  it("validates friend request, relationship, and list DTO schemas with zero PII fields", () => {
    expect(FriendshipStatusSchema.parse("pending")).toBe("pending");
    expect(FriendshipStatusSchema.parse("accepted")).toBe("accepted");
    expect(FriendRelationshipStatusSchema.parse("pending_sent")).toBe(
      "pending_sent",
    );

    expect(
      FriendRequestCreateSchema.parse({ targetUserId: "user_abc-123" }),
    ).toEqual({ targetUserId: "user_abc-123" });
    expect(
      FriendRequestCreateSchema.safeParse({ targetUserId: "a@b.com" }).success,
    ).toBe(false);

    expect(FriendRequestUpdateSchema.parse({ action: "accept" })).toEqual({
      action: "accept",
    });
    expect(
      FriendRequestUpdateSchema.safeParse({ action: "decline" }).success,
    ).toBe(false);

    const friend = FriendSummaryDtoSchema.parse({
      userId: "user_2",
      displayName: "MallardAce",
      duck: DEFAULT_DUCK_COSMETICS,
      profilePublic: false,
      gamesPlayed: null,
      avgWpmTenths: null,
      bestWpmTenths: null,
      since: "2026-12-09T12:00:00.000Z",
    });
    const reqDto = FriendRequestDtoSchema.parse({
      userId: "user_3",
      displayName: "QuackRunner",
      duck: DEFAULT_DUCK_COSMETICS,
      profilePublic: true,
      createdAt: "2026-12-09T12:00:00.000Z",
    });

    expect("email" in FriendSummaryDtoSchema.shape).toBe(false);
    expect("email" in FriendRequestDtoSchema.shape).toBe(false);

    expect(
      FriendsListResponseSchema.parse({
        friends: [friend],
        incoming: [reqDto],
        outgoing: [],
      }),
    ).toBeDefined();

    expect(
      FriendRelationshipResponseSchema.parse({
        userId: "user_2",
        status: "accepted",
      }),
    ).toEqual({ userId: "user_2", status: "accepted" });
  });
});
