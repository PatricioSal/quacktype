import type {
  Difficulty,
  FriendshipStatus,
  LayoutConfig,
  MatchMode,
  Plan,
  RoomType,
  TelemetrySummary,
  UserRole,
  VisualSettings,
} from "@typing-game/shared";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  displayName: text("display_name"),
  plan: text("plan").$type<Plan>().notNull().default("free"),
  role: text("role").$type<UserRole>().notNull().default("user"),
  donatedAt: timestamp("donated_at", { withTimezone: true }),
  totalDonatedCents: integer("total_donated_cents").notNull().default(0),
  stripeCustomerId: text("stripe_customer_id").unique(),
  profilePublic: boolean("profile_public").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [index("idx_sessions_user_id").on(table.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("idx_accounts_user_id").on(table.userId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("idx_verifications_identifier").on(table.identifier)],
);

export const userPreferences = pgTable("user_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  visualSettings: jsonb("visual_settings").$type<VisualSettings>().notNull(),
  activeLayout: jsonb("active_layout").$type<LayoutConfig>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const userStats = pgTable("user_stats", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  gamesPlayed: integer("games_played").notNull().default(0),
  cleanGamesPlayed: integer("clean_games_played").notNull().default(0),
  multiplayerWins: integer("multiplayer_wins").notNull().default(0),
  totalWordsTyped: integer("total_words_typed").notNull().default(0),
  avgWpmTenths: integer("avg_wpm_tenths").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const leaderboardEntries = pgTable(
  "leaderboard_entries",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    difficulty: text("difficulty").$type<Difficulty>().notNull(),
    mode: text("mode").$type<MatchMode>().notNull(),
    bestWpmTenths: integer("best_wpm_tenths").notNull(),
    accuracyBps: integer("accuracy_bps").notNull(),
    matchId: text("match_id").notNull(),
    achievedAt: timestamp("achieved_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "pk_leaderboard_entries",
      columns: [table.userId, table.difficulty, table.mode],
    }),
    index("idx_leaderboard_rank").on(
      table.difficulty,
      table.mode,
      table.bestWpmTenths.desc(),
      table.achievedAt.asc(),
    ),
  ],
);

export const recentMatches = pgTable(
  "recent_matches",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mode: text("mode").$type<MatchMode>().notNull(),
    roomType: text("room_type").$type<RoomType>().notNull(),
    difficulty: text("difficulty").$type<Difficulty>().notNull(),
    isRanked: boolean("is_ranked").notNull().default(true),
    wpmTenths: integer("wpm_tenths").notNull(),
    grossWpmTenths: integer("gross_wpm_tenths").notNull(),
    accuracyBps: integer("accuracy_bps").notNull(),
    durationMs: integer("duration_ms").notNull(),
    placement: integer("placement"),
    playerCount: integer("player_count").notNull().default(1),
    flagged: boolean("flagged").notNull().default(false),
    flagReason: text("flag_reason"),
    telemetrySummary: jsonb("telemetry_summary").$type<TelemetrySummary | null>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_recent_matches_user").on(table.userId, table.createdAt.desc()),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    stripeSessionId: text("stripe_session_id").notNull().unique(),
    stripePaymentIntentId: text("stripe_payment_intent_id").unique(),
    kind: text("kind").$type<"supporter_pack" | "tip">().notNull(),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull().default("usd"),
    status: text("status").$type<"completed" | "refunded">().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    refundedAt: timestamp("refunded_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_payments_user_created").on(table.userId, table.createdAt.desc()),
  ],
);

export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").primaryKey(),
    count: integer("count").notNull(),
    lastRequest: bigint("last_request", { mode: "number" }).notNull(),
  },
  (table) => [index("idx_rate_limits_last_request").on(table.lastRequest)],
);

export const friendships = pgTable(
  "friendships",
  {
    userLowId: text("user_low_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    userHighId: text("user_high_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    requesterId: text("requester_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status")
      .$type<FriendshipStatus>()
      .notNull()
      .default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "pk_friendships",
      columns: [table.userLowId, table.userHighId],
    }),
    index("idx_friendships_low_status").on(table.userLowId, table.status),
    index("idx_friendships_high_status").on(table.userHighId, table.status),
  ],
);

export const schema = {
  users,
  sessions,
  accounts,
  verifications,
  userPreferences,
  userStats,
  leaderboardEntries,
  recentMatches,
  payments,
  rateLimits,
  friendships,
};

export const BETTER_AUTH_SCHEMA = {
  user: users,
  session: sessions,
  account: accounts,
  verification: verifications,
};
