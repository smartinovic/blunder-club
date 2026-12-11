-- Baseline: the whole schema as of 2026-08-23.
--
-- Written to be safe on a database that already has these objects (the local
-- dev Postgres and production Neon were both built by `drizzle-kit push`
-- before migrations existed), so applying it there only records the
-- migration. Keep future migrations idempotent for the same reason.

CREATE TABLE IF NOT EXISTS "blunders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"game_id" uuid NOT NULL,
	"ply" integer NOT NULL,
	"move_number" integer NOT NULL,
	"fen" text NOT NULL,
	"opp_last_move" text,
	"opp_last_uci" text,
	"played_san" text NOT NULL,
	"played_uci" text NOT NULL,
	"best_san" text NOT NULL,
	"best_uci" text NOT NULL,
	"pv" jsonb DEFAULT '[]'::jsonb,
	"eval_before" integer NOT NULL,
	"eval_after" integer NOT NULL,
	"cp_loss" integer NOT NULL,
	"mate_before" integer,
	"mate_after" integer,
	"clock_before" real,
	"clock_after" real,
	"time_spent" real,
	"phase" text NOT NULL,
	"severity" text NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "blunders_phase_check" CHECK ("blunders"."phase" in ('opening', 'middlegame', 'endgame')),
	CONSTRAINT "blunders_severity_check" CHECK ("blunders"."severity" in ('losing', 'advantage_lost', 'still_winning'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "drill_attempts" (
	"attempt_id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"category" text NOT NULL,
	"correct" boolean NOT NULL,
	"seconds" real NOT NULL,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "drills" (
	"user_id" text NOT NULL,
	"category" text NOT NULL,
	"band" integer DEFAULT 1 NOT NULL,
	"cycle" integer DEFAULT 1 NOT NULL,
	"idx" integer DEFAULT 0 NOT NULL,
	"cur_correct" integer DEFAULT 0 NOT NULL,
	"cur_seconds" real DEFAULT 0 NOT NULL,
	"cycles" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "drills_user_id_category_pk" PRIMARY KEY("user_id","category")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "fundamentals" (
	"user_id" text NOT NULL,
	"position_id" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "fundamentals_user_id_position_id_pk" PRIMARY KEY("user_id","position_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "games" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"platform" text NOT NULL,
	"external_id" text NOT NULL,
	"url" text,
	"pgn" text NOT NULL,
	"time_class" text,
	"time_control" text,
	"color" text NOT NULL,
	"my_rating" integer,
	"opp_rating" integer,
	"result" text NOT NULL,
	"termination" text,
	"opening" text,
	"eco" text,
	"played_at" timestamp with time zone,
	"move_count" integer,
	"analyzed_at" timestamp with time zone,
	"analyzer" jsonb,
	"analysis_error" text,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "games_platform_check" CHECK ("games"."platform" in ('chesscom', 'lichess')),
	CONSTRAINT "games_color_check" CHECK ("games"."color" in ('white', 'black')),
	CONSTRAINT "games_result_check" CHECK ("games"."result" in ('win', 'loss', 'draw'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "linked_accounts" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"platform" text NOT NULL,
	"username" text NOT NULL,
	"ratings" jsonb DEFAULT '{}'::jsonb,
	"last_synced_at" timestamp with time zone,
	"backfill_since" timestamp with time zone,
	"backfill_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "linked_accounts_platform_check" CHECK ("linked_accounts"."platform" in ('chesscom', 'lichess'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "plans" (
	"user_id" text PRIMARY KEY NOT NULL,
	"generated_at" timestamp with time zone DEFAULT now(),
	"content" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "srs" (
	"blunder_id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"reps" integer DEFAULT 0 NOT NULL,
	"lapses" integer DEFAULT 0 NOT NULL,
	"due_on" date,
	"retired" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "training_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"blunder_id" uuid NOT NULL,
	"correct" boolean NOT NULL,
	"kind" text,
	"is_review" boolean DEFAULT false NOT NULL,
	"attempt_id" text,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_prefs" (
	"user_id" text PRIMARY KEY NOT NULL,
	"primary_time_class" text,
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "blunders" ADD CONSTRAINT "blunders_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "srs" ADD CONSTRAINT "srs_blunder_id_blunders_id_fk" FOREIGN KEY ("blunder_id") REFERENCES "public"."blunders"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "training_log" ADD CONSTRAINT "training_log_blunder_id_blunders_id_fk" FOREIGN KEY ("blunder_id") REFERENCES "public"."blunders"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "blunders_user_game_ply" ON "blunders" USING btree ("user_id","game_id","ply");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "blunders_tags_gin" ON "blunders" USING gin ("tags");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "drill_attempts_user_category" ON "drill_attempts" USING btree ("user_id","category");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "games_user_platform_external" ON "games" USING btree ("user_id","platform","external_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "games_user_analyzed" ON "games" USING btree ("user_id","analyzed_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "games_user_played" ON "games" USING btree ("user_id","played_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "linked_accounts_user_platform" ON "linked_accounts" USING btree ("user_id","platform");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "srs_user" ON "srs" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "training_log_user" ON "training_log" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "training_log_attempt" ON "training_log" USING btree ("attempt_id");