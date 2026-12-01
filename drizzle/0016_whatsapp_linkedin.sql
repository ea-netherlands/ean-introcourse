-- WhatsApp community link on the start page (general / per group / per person, see src/lib/whatsapp.ts)
-- and LinkedIn profile links for participants and facilitators.
CREATE TABLE IF NOT EXISTS "site_settings" (
  "key" text PRIMARY KEY NOT NULL,
  "value" text,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN IF NOT EXISTS "whatsapp_url" text;
--> statement-breakpoint
ALTER TABLE "participants" ADD COLUMN IF NOT EXISTS "whatsapp_url" text;
--> statement-breakpoint
ALTER TABLE "participants" ADD COLUMN IF NOT EXISTS "linkedin_url" text;
