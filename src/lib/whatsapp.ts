/**
 * WhatsApp community link on the "Start here" page (where introductions happen now).
 * Which link someone sees, most specific first:
 *   1. their own link (participants.whatsapp_url, set by an admin on their participant page)
 *   2. their group's link (groups.whatsapp_url, Groups → Set up)
 *   3. the general community link (site_settings "whatsapp_community_url", admin homepage)
 * Also: LinkedIn profile URL clean-up (participants.linkedin_url).
 */
import { eq } from "drizzle-orm";
import { db, ensureMigrated, groups, siteSettings } from "@/db";

export const WHATSAPP_SETTING = "whatsapp_community_url";

export async function getSetting(key: string): Promise<string | null> {
  await ensureMigrated();
  const [row] = await db.select({ value: siteSettings.value }).from(siteSettings).where(eq(siteSettings.key, key)).limit(1);
  return row?.value ?? null;
}

export async function setSetting(key: string, value: string | null): Promise<void> {
  await ensureMigrated();
  await db.delete(siteSettings).where(eq(siteSettings.key, key));
  if (value) await db.insert(siteSettings).values({ key, value });
}

/**
 * A WhatsApp invite link, or "" to clear. Throws a readable message for anything else.
 * Accepts chat.whatsapp.com group/community links, whatsapp.com/channel links and wa.me links.
 */
export function cleanWhatsappUrl(input: unknown): string | null {
  if (input == null) return null;
  if (typeof input !== "string") throw new Error("The WhatsApp link must be text.");
  let v = input.trim();
  if (!v) return null;
  if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
  let url: URL;
  try { url = new URL(v); } catch { throw new Error("That doesn't look like a link."); }
  const host = url.hostname.toLowerCase();
  if (!(host === "wa.me" || host === "whatsapp.com" || host.endsWith(".whatsapp.com"))) {
    throw new Error("Use a WhatsApp invite link (https://chat.whatsapp.com/…).");
  }
  url.protocol = "https:";
  return url.toString().slice(0, 300);
}

/** A LinkedIn profile link, or null to clear. Throws a readable message for anything else. */
export function cleanLinkedinUrl(input: unknown): string | null {
  if (input == null) return null;
  if (typeof input !== "string") throw new Error("The LinkedIn link must be text.");
  let v = input.trim();
  if (!v) return null;
  if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
  let url: URL;
  try { url = new URL(v); } catch { throw new Error("That doesn't look like a LinkedIn link."); }
  const host = url.hostname.toLowerCase();
  if (!(host === "linkedin.com" || host.endsWith(".linkedin.com"))) {
    throw new Error("Use your LinkedIn profile link (https://www.linkedin.com/in/…).");
  }
  url.protocol = "https:";
  return url.toString().slice(0, 300);
}

/** Same as cleanLinkedinUrl, but returns null instead of throwing (for data from the application form). */
export function safeLinkedinUrl(input: unknown): string | null {
  try { return cleanLinkedinUrl(input); } catch { return null; }
}

/** The WhatsApp link this person's start page shows, and where it comes from. */
export async function whatsappLinkFor(
  me: { whatsappUrl?: string | null; groupId?: string | null } | null
): Promise<{ url: string; source: "person" | "group" | "community" } | null> {
  if (me?.whatsappUrl) return { url: me.whatsappUrl, source: "person" };
  if (me?.groupId) {
    await ensureMigrated();
    const [g] = await db.select({ url: groups.whatsappUrl }).from(groups).where(eq(groups.id, me.groupId)).limit(1);
    if (g?.url) return { url: g.url, source: "group" };
  }
  const general = await getSetting(WHATSAPP_SETTING);
  return general ? { url: general, source: "community" } : null;
}
