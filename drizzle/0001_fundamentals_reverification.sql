ALTER TABLE "fundamentals" ADD COLUMN IF NOT EXISTS "reps" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "fundamentals" ADD COLUMN IF NOT EXISTS "lapses" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "fundamentals" ADD COLUMN IF NOT EXISTS "due_on" date;--> statement-breakpoint
ALTER TABLE "fundamentals" ADD COLUMN IF NOT EXISTS "secured" boolean DEFAULT false NOT NULL;