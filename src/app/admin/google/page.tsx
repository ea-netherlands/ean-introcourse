/**
 * /admin/google — connect the EA Google account (programmes@) so the site sends calendar invites
 * with a Meet link for every group (src/lib/calendar-sync.ts), and see how the sync is doing.
 */
import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db, ensureMigrated, groups, participants } from "@/db";
import { getGoogleConnection, oauthConfigured } from "@/lib/google-calendar";
import { appUrl } from "@/lib/url";
import { formatGroupTiming } from "@/lib/availability";
import { GoogleActions } from "./google-actions";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  not_configured: "The Google client isn't set up yet: do steps 1–4 below first.",
  denied: "Google sign-in was cancelled.",
  state: "That sign-in couldn't be checked (it took too long or came from another tab). Please click Connect again.",
  no_code: "Google didn't send a sign-in code. Please try again.",
  exchange: "Google didn't accept the sign-in.",
};

export default async function GooglePage({
  searchParams,
}: {
  searchParams: Promise<{ connected?: string; error?: string; detail?: string }>;
}) {
  await ensureMigrated();
  const sp = await searchParams;
  const configured = oauthConfigured();
  const conn = await getGoogleConnection();
  const rows = await db
    .select({
      id: groups.id, name: groups.name, cohort: groups.cohort, timing: groups.timing,
      eventId: groups.googleEventId, meet: groups.googleMeetLink, facilitator: participants.name,
    })
    .from(groups)
    .leftJoin(participants, eq(participants.id, groups.facilitatorId))
    .where(eq(groups.active, true))
    .orderBy(asc(groups.cohort), asc(groups.name));
  const redirectUri = appUrl("/api/admin/google/callback");

  return (
    <div className="max-w-4xl">
      <h1 className="text-2xl text-slate-900 mb-1">Google Calendar</h1>
      <p className="text-sm text-slate-500 mb-5">
        When connected, the site sends every group one calendar invite from the EA account, with a Google Meet link:
        applicants get it as soon as they book their 1st choice (a reserved place), are removed when rejected, and
        everyone gets an update when a session moves. Change sessions on the site, not in Google Calendar.
      </p>

      {sp.connected && (
        <p className="mb-4 text-sm rounded-lg bg-teal-50 border border-teal-200 text-teal-800 px-3 py-2">
          Connected. The groups are being added to Google Calendar now; reload this page in a minute to see them.
        </p>
      )}
      {sp.error && (
        <p className="mb-4 text-sm rounded-lg bg-red-50 border border-red-200 text-red-700 px-3 py-2">
          {ERRORS[sp.error] ?? "Something went wrong."} {sp.detail ? `(${sp.detail})` : ""}
        </p>
      )}

      {/* Connection */}
      <div className="border border-slate-200 rounded-xl p-5 bg-white mb-6">
        <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wide mb-3">Connection</h2>
        {conn && configured ? (
          <>
            <p className="text-sm text-slate-700">
              Connected as <strong>{conn.email ?? "a Google account"}</strong> since{" "}
              {conn.connectedAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}.
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Last successful sync:{" "}
              {conn.lastSyncAt
                ? conn.lastSyncAt.toLocaleString("en-GB", { timeZone: "Europe/Amsterdam", dateStyle: "medium", timeStyle: "short" })
                : "not yet"}
            </p>
            {conn.lastError && (
              <p className="mt-2 text-sm rounded-lg bg-amber-50 border border-amber-200 text-amber-800 px-3 py-2">
                Last problem ({conn.lastErrorAt?.toLocaleString("en-GB", { timeZone: "Europe/Amsterdam", dateStyle: "medium", timeStyle: "short" })}):{" "}
                {conn.lastError}
              </p>
            )}
            <GoogleActions connected />
          </>
        ) : configured ? (
          <>
            <p className="text-sm text-slate-700 mb-3">
              Not connected yet. Click the button and sign in as <strong>programmes@effectiefaltruisme.nl</strong>; allow
              the calendar access Google asks for.
            </p>
            <a
              href="/api/admin/google/connect"
              className="inline-flex items-center text-sm font-medium px-4 py-2 rounded-lg bg-teal-700 text-white hover:bg-teal-800"
            >
              Connect Google account
            </a>
          </>
        ) : (
          <p className="text-sm text-slate-700">Not set up yet: follow the steps below once.</p>
        )}
      </div>

      {/* Groups */}
      <div className="border border-slate-200 rounded-xl p-5 bg-white mb-6">
        <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wide mb-3">Groups</h2>
        {rows.length === 0 ? (
          <p className="text-sm text-slate-500">No active groups.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                <th className="py-1.5 pr-3 font-medium">Group</th>
                <th className="py-1.5 pr-3 font-medium">Cohort</th>
                <th className="py-1.5 pr-3 font-medium">Facilitator</th>
                <th className="py-1.5 pr-3 font-medium">In Google Calendar</th>
                <th className="py-1.5 font-medium">Meet link</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((g) => (
                <tr key={g.id} className="border-b border-slate-100 last:border-0">
                  <td className="py-1.5 pr-3">
                    <Link href={`/admin/sessions?group=${g.id}`} className="text-teal-700 hover:underline">{g.name}</Link>
                    {g.timing && <span className="text-xs text-slate-400 ml-1.5">{formatGroupTiming(g.timing)}</span>}
                  </td>
                  <td className="py-1.5 pr-3 text-slate-600">{g.cohort ?? "—"}</td>
                  <td className="py-1.5 pr-3 text-slate-600">{g.facilitator ?? <span className="text-amber-700">none yet</span>}</td>
                  <td className="py-1.5 pr-3">
                    {g.eventId ? <span className="text-teal-700">Yes</span> : <span className="text-slate-400">Not yet</span>}
                  </td>
                  <td className="py-1.5 text-slate-600 break-all">
                    {g.meet ? <a href={g.meet} target="_blank" rel="noreferrer" className="text-teal-700 hover:underline">{g.meet.replace(/^https?:\/\//, "")}</a> : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="text-xs text-slate-500 mt-3">
          A group gets its invite once it has sessions: a facilitator, a day &amp; time, and a cohort start date (Groups → Set up).
        </p>
      </div>

      {/* Setup */}
      <details className="border border-slate-200 rounded-xl p-5 bg-white" open={!configured}>
        <summary className="text-sm font-semibold text-slate-700 uppercase tracking-wide cursor-pointer">
          One-time setup (about 10 minutes)
        </summary>
        <ol className="list-decimal pl-5 mt-3 space-y-2 text-sm text-slate-700">
          <li>
            Go to <a className="text-teal-700 hover:underline" href="https://console.cloud.google.com" target="_blank" rel="noreferrer">console.cloud.google.com</a>,
            signed in as programmes@effectiefaltruisme.nl, and create a project (e.g. &ldquo;EAN Intro Course&rdquo;).
          </li>
          <li>Under <em>APIs &amp; Services → Library</em>, search for <strong>Google Calendar API</strong> and click <em>Enable</em>.</li>
          <li>
            Under <em>Google Auth Platform</em> (or <em>OAuth consent screen</em>), choose audience <strong>Internal</strong> (only EA accounts
            can use it, so Google doesn&rsquo;t need to review it), app name &ldquo;EAN Intro Course&rdquo;, and programmes@ as the support email.
          </li>
          <li>
            Under <em>Clients</em> (or <em>Credentials</em>), create an <strong>OAuth client</strong> of type <em>Web application</em> with this
            authorised redirect URI:
            <code className="block mt-1 mb-1 px-2 py-1 rounded bg-slate-100 text-xs break-all">{redirectUri}</code>
            Then put the <strong>Client ID</strong> and <strong>Client secret</strong> in Vercel (Settings → Environment Variables) as{" "}
            <code className="text-xs">GOOGLE_OAUTH_CLIENT_ID</code> and <code className="text-xs">GOOGLE_OAUTH_CLIENT_SECRET</code>, and redeploy.
          </li>
          <li>Come back to this page and click <em>Connect Google account</em>.</li>
          <li className="text-slate-500">
            Optional: facilitators join the Meet as guests. To give them the host controls too (mute, remove someone), a Workspace
            admin can turn off <em>Host management</em> under admin.google.com → Apps → Google Workspace → Google Meet.
          </li>
        </ol>
      </details>
    </div>
  );
}
