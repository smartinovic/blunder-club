ALTER TABLE "fundamentals" ADD COLUMN IF NOT EXISTS "last_attempt_id" text;--> statement-breakpoint
ALTER TABLE "user_prefs" ADD COLUMN IF NOT EXISTS "timezone" text;