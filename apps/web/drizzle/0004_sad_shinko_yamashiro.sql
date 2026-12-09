ALTER TABLE "user_stats" ADD COLUMN "clean_games_played" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE "user_stats" SET "clean_games_played" = "games_played" WHERE "avg_wpm_tenths" > 0 OR "total_words_typed" > 0;