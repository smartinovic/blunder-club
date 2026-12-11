ALTER TABLE "games" ADD COLUMN IF NOT EXISTS "username" text;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN IF NOT EXISTS "archived_at" timestamp with time zone;--> statement-breakpoint
-- Existing games predate per-game usernames. They belong to whoever is linked
-- for that platform right now, which is true for anyone who has not relinked.
UPDATE "games" g
SET "username" = a."username"
FROM "linked_accounts" a
WHERE g."user_id" = a."user_id"
  AND g."platform" = a."platform"
  AND g."username" IS NULL;
