/**
 * Google Calendar sync: every active group with automatic sessions (src/lib/session-sync.ts) gets
 * ONE recurring event series in the EA calendar, with an automatic Google Meet link.
 *
 * Guests: the group's facilitator, its participants, and applicants who booked the group as their
 * 1st choice and are still pending (their place is reserved). Rejecting/deleting an application
 * or moving someone removes them, and Google sends them a cancellation. Guests can't see each other.
 *
 * The site is the source of truth: each sync compares Google with the site and only changes what
 * differs (sendUpdates=all, so Google emails guests about real changes):
 *  - the series starts at the week-1 session, weekly, one occurrence per session;
 *  - an occurrence whose session was moved (or uses an exception date) is moved in Google too;
 *  - title/description/location are only re-sent when they changed (hash in groups.google_synced_hash),
 *    so Google's own text formatting never causes repeat "updated" emails.
 * Errors never break the page that triggered the sync: they're logged and shown on /admin/google.
 */
import { createHash } from "crypto";
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { applications, db, ensureMigrated, fellowshipSessions, groups, participants } from "@/db";
import { SESSION_DURATION_MINUTES } from "@/lib/calendar";
import { calendarApi, getGoogleAccess, GoogleApiError, recordSyncResult } from "@/lib/google-calendar";
import { appUrl } from "@/lib/url";

const TZ = "Europe/Amsterdam";
const CONTACT_EMAIL = "programmes@effectiefaltruisme.nl";

type Access = { token: string; calendarId: string };
interface Attendee { email: string; displayName?: string; responseStatus?: string; organizer?: boolean; self?: boolean }
interface GEvent {
  id: string;
  status?: string;
  summary?: string;
  start?: { dateTime?: string };
  originalStartTime?: { dateTime?: string };
  recurrence?: string[];
  attendees?: Attendee[];
  hangoutLink?: string;
  conferenceData?: unknown;
}

/** Event id for a group's series: Google allows a-v and 0-9, so hex of the group id fits. */
export function seriesEventId(groupId: string): string {
  return `ean${Buffer.from(groupId, "utf8").toString("hex")}`;
}

/** A moment as Dutch wall-clock time, "2027-01-05T19:30:00" (sent with timeZone Europe/Amsterdam). */
function localDateTime(d: Date): string {
  return d.toLocaleString("sv-SE", { timeZone: TZ, hour12: false }).replace(" ", "T");
}
const at = (d: Date) => ({ dateTime: localDateTime(d), timeZone: TZ });
const endOf = (d: Date) => new Date(d.getTime() + SESSION_DURATION_MINUTES * 60_000);
const sameMoment = (iso: string | undefined, d: Date) => !!iso && new Date(iso).getTime() === d.getTime();

/** Emails of the real guests (not the EA account itself). */
function guestSet(list: Attendee[] | undefined): Set<string> {
  return new Set((list ?? []).filter((a) => !a.organizer && !a.self).map((a) => a.email.toLowerCase()));
}
function sameSet(a: Set<string>, b: Set<string>) {
  return a.size === b.size && [...a].every((x) => b.has(x));
}
/** The wanted guest list, keeping Google's entries (and their yes/no answers) for people who stay. */
function mergeAttendees(current: Attendee[] | undefined, wanted: Map<string, string>): Attendee[] {
  const keep = (current ?? []).filter((a) => a.organizer || a.self || wanted.has(a.email.toLowerCase()));
  const have = new Set(keep.map((a) => a.email.toLowerCase()));
  const add = [...wanted].filter(([e]) => !have.has(e)).map(([email, displayName]) => ({ email, displayName }));
  return [...keep, ...add];
}

/** Everything the group's series should look like, read from the site's database. */
async function wantedSeries(groupId: string) {
  const [g] = await db.select().from(groups).where(eq(groups.id, groupId)).limit(1);
  if (!g) return null;
  const sessions = await db
    .select({ id: fellowshipSessions.id, scheduledAt: fellowshipSessions.scheduledAt, meetLink: fellowshipSessions.meetLink })
    .from(fellowshipSessions)
    .where(and(eq(fellowshipSessions.groupId, groupId), isNotNull(fellowshipSessions.week)))
    .orderBy(asc(fellowshipSessions.week));

  const guests = new Map<string, string>(); // email → name
  if (g.facilitatorId) {
    const [f] = await db.select({ email: participants.email, name: participants.name }).from(participants).where(eq(participants.id, g.facilitatorId)).limit(1);
    if (f) guests.set(f.email.toLowerCase(), f.name);
  }
  const members = await db
    .select({ email: participants.email, name: participants.name })
    .from(participants)
    .where(and(eq(participants.groupId, groupId), eq(participants.role, "participant")));
  for (const m of members) guests.set(m.email.toLowerCase(), m.name);
  const holds = await db
    .select({ email: applications.email, name: applications.name })
    .from(applications)
    .where(and(eq(applications.slotId, groupId), eq(applications.status, "pending")));
  for (const h of holds) if (!guests.has(h.email.toLowerCase())) guests.set(h.email.toLowerCase(), h.name);

  // The link most sessions use (a facilitator may have set their own), else the Meet link.
  const counts = new Map<string, number>();
  for (const s of sessions) if (s.meetLink) counts.set(s.meetLink, (counts.get(s.meetLink) ?? 0) + 1);
  const link = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? g.googleMeetLink ?? null;

  const summary = `EA Netherlands Intro Course (${g.name})`;
  const description = [
    `The weekly online discussion of the EA Netherlands Intro Course: ${sessions.length} sessions of ${SESSION_DURATION_MINUTES} minutes.`,
    link ? `Join the session: ${link}` : "",
    `Course materials: ${appUrl("/materials")}`,
    `Your group and sessions: ${appUrl("/account")}`,
    "Applied but not accepted yet? Then this is the place we reserved for you. We'll email you when your application is accepted. If it isn't, this invitation will be cancelled.",
    `Questions? ${CONTACT_EMAIL}`,
  ].filter(Boolean).join("\n\n");
  const location = g.format && g.format !== "online" && g.location ? g.location : link ?? "";
  const contentHash = createHash("sha256").update(JSON.stringify([summary, description, location])).digest("hex").slice(0, 32);
  return { group: g, sessions, guests, link, summary, description, location, contentHash };
}

/**
 * Bring one group's series in Google in line with the site. Never throws; does nothing when Google
 * isn't connected, the group is closed, or it has no automatic sessions yet.
 */
export async function syncGroupCalendar(groupId: string): Promise<"synced" | "skipped" | "error"> {
  let access: Access | null;
  try {
    access = await getGoogleAccess();
  } catch (err) {
    await recordSyncResult(err instanceof Error ? err.message : String(err)).catch(() => {});
    return "error";
  }
  if (!access) return "skipped";
  try {
    await ensureMigrated();
    const want = await wantedSeries(groupId);
    if (!want || !want.group.active || want.sessions.length === 0) return "skipped";
    await reconcile(access, want);
    await recordSyncResult(null);
    return "synced";
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[calendar-sync] group ${groupId}:`, message);
    await recordSyncResult(`Group "${groupId}": ${message}`).catch(() => {});
    return "error";
  }
}

async function getEvent(access: Access, id: string): Promise<GEvent | null> {
  try {
    return await calendarApi<GEvent>(access, "GET", `/${encodeURIComponent(id)}`);
  } catch (err) {
    if (err instanceof GoogleApiError && (err.status === 404 || err.status === 410)) return null;
    throw err;
  }
}

async function reconcile(access: Access, want: NonNullable<Awaited<ReturnType<typeof wantedSeries>>>) {
  const { group, sessions, guests } = want;
  const id = group.googleEventId ?? seriesEventId(group.id);
  const first = sessions[0].scheduledAt;
  const rrule = `RRULE:FREQ=WEEKLY;COUNT=${sessions.length}`;
  const write = { conferenceDataVersion: "1", sendUpdates: "all" };
  const content = { summary: want.summary, description: want.description, location: want.location };

  let ev = await getEvent(access, id);
  let contentSent = false;
  if (!ev) {
    try {
      ev = await calendarApi<GEvent>(access, "POST", "", write, {
        id,
        ...content,
        start: at(first),
        end: at(endOf(first)),
        recurrence: [rrule],
        attendees: [...guests].map(([email, displayName]) => ({ email, displayName })),
        guestsCanSeeOtherGuests: false,
        guestsCanInviteOthers: false,
        guestsCanModify: false,
        conferenceData: { createRequest: { requestId: `${id}-meet`, conferenceSolutionKey: { type: "hangoutsMeet" } } },
      });
      contentSent = true;
    } catch (err) {
      // 409: the id is taken (e.g. by an earlier, deleted series): use that event below.
      if (!(err instanceof GoogleApiError && err.status === 409)) throw err;
      ev = await getEvent(access, id);
      if (!ev) throw err;
    }
  }
  if (!ev) return;

  if (!contentSent) {
    const patch: Record<string, unknown> = {};
    if (ev.status === "cancelled") patch.status = "confirmed";
    if (group.googleSyncedHash !== want.contentHash) Object.assign(patch, content);
    if (!sameMoment(ev.start?.dateTime, first)) {
      patch.start = at(first);
      patch.end = at(endOf(first));
    }
    if (!(ev.recurrence ?? []).includes(rrule)) patch.recurrence = [rrule];
    if (!sameSet(guestSet(ev.attendees), new Set(guests.keys()))) patch.attendees = mergeAttendees(ev.attendees, guests);
    if (!ev.hangoutLink && !ev.conferenceData) {
      patch.conferenceData = { createRequest: { requestId: `${id}-meet-${Date.now()}`, conferenceSolutionKey: { type: "hangoutsMeet" } } };
    }
    if (Object.keys(patch).length) {
      ev = (await calendarApi<GEvent>(access, "PATCH", `/${encodeURIComponent(id)}`, write, patch)) ?? ev;
    }
  }

  // Remember the series and its Meet link; sessions without a link get the Meet link.
  const meet = ev.hangoutLink ?? group.googleMeetLink ?? null;
  await db
    .update(groups)
    .set({ googleEventId: id, googleMeetLink: meet, googleSyncedHash: want.contentHash })
    .where(eq(groups.id, group.id));
  if (meet) {
    await db
      .update(fellowshipSessions)
      .set({ meetLink: meet })
      .where(and(eq(fellowshipSessions.groupId, group.id), isNull(fellowshipSessions.meetLink)));
    // The Meet link only exists now (new series): add it to the description quietly. Google's own
    // invitation already carries the Meet details, so no extra "updated" email is needed.
    if (!want.link) {
      const fresh = await wantedSeries(group.id);
      if (fresh) {
        await calendarApi(access, "PATCH", `/${encodeURIComponent(id)}`, { sendUpdates: "none" }, {
          summary: fresh.summary, description: fresh.description, location: fresh.location,
        });
        await db.update(groups).set({ googleSyncedHash: fresh.contentHash }).where(eq(groups.id, group.id));
      }
    }
  }

  // Occurrences: the n-th one belongs to the n-th session. Move it, and fix its guest list
  // (an occurrence moved earlier keeps its own guest list in Google).
  const list = await calendarApi<{ items?: GEvent[] }>(access, "GET", `/${encodeURIComponent(id)}/instances`, { maxResults: "50" });
  const occurrences = (list?.items ?? [])
    .filter((o) => o.status !== "cancelled")
    .sort((a, b) => new Date(a.originalStartTime?.dateTime ?? 0).getTime() - new Date(b.originalStartTime?.dateTime ?? 0).getTime());
  const wantedGuests = new Set(guests.keys());
  for (let i = 0; i < sessions.length && i < occurrences.length; i++) {
    const o = occurrences[i];
    const when = sessions[i].scheduledAt;
    const patch: Record<string, unknown> = {};
    if (!sameMoment(o.start?.dateTime, when)) {
      patch.start = at(when);
      patch.end = at(endOf(when));
    }
    if (!sameSet(guestSet(o.attendees), wantedGuests)) patch.attendees = mergeAttendees(o.attendees, guests);
    if (Object.keys(patch).length) {
      await calendarApi(access, "PATCH", `/${encodeURIComponent(o.id)}`, { sendUpdates: "all" }, patch);
    }
  }
}

/** Sync every active group (after connecting Google, and from the daily cron via session-sync). */
export async function syncAllCalendars(): Promise<{ synced: number; skipped: number; errors: number }> {
  await ensureMigrated();
  const rows = await db.select({ id: groups.id }).from(groups).where(eq(groups.active, true));
  const result = { synced: 0, skipped: 0, errors: 0 };
  for (const r of rows) {
    const x = await syncGroupCalendar(r.id);
    if (x === "synced") result.synced++;
    else if (x === "error") result.errors++;
    else result.skipped++;
  }
  return result;
}

/** A group is deleted: cancel its series (Google tells the guests). Never throws. */
export async function deleteGroupCalendar(eventId: string | null | undefined): Promise<void> {
  if (!eventId) return;
  try {
    const access = await getGoogleAccess();
    if (!access) return;
    await calendarApi(access, "DELETE", `/${encodeURIComponent(eventId)}`, { sendUpdates: "all" });
  } catch (err) {
    if (err instanceof GoogleApiError && (err.status === 404 || err.status === 410)) return;
    console.error("[calendar-sync] delete", err);
    await recordSyncResult(`Deleting a group's events: ${err instanceof Error ? err.message : String(err)}`).catch(() => {});
  }
}
