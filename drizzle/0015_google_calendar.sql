-- Google Calendar: the site sends invites from the EA account (programmes@). An admin connects
-- that account once (OAuth, "Connect Google"); the refresh token is stored here. Every group gets
-- one event series in that calendar (groups.google_event_id) with an automatic Meet link.
CREATE TABLE IF NOT EXISTS "google_connection" (
  "id" text PRIMARY KEY NOT NULL,
  "email" text,
  "refresh_token" text NOT NULL,
  "connected_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_sync_at" timestamp with time zone,
  "last_error" text,
  "last_error_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN IF NOT EXISTS "google_event_id" text;
--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN IF NOT EXISTS "google_meet_link" text;
--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN IF NOT EXISTS "google_synced_hash" text;
