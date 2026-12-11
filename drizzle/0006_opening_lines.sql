CREATE TABLE IF NOT EXISTS "opening_lines" (
	"user_id" text NOT NULL,
	"line_id" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"learned_at" timestamp with time zone,
	"reps" integer DEFAULT 0 NOT NULL,
	"lapses" integer DEFAULT 0 NOT NULL,
	"due_on" date,
	"retired" boolean DEFAULT false NOT NULL,
	"last_attempt_id" text,
	"last_attempt_at" timestamp with time zone,
	CONSTRAINT "opening_lines_user_id_line_id_pk" PRIMARY KEY("user_id","line_id")
);
