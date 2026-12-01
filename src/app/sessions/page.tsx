/**
 * /sessions — session planning for facilitators (and admins)
 *
 * Facilitators can schedule sessions for their own group.
 * Admins see all groups.
 */
import { redirect } from "next/navigation";
import { eq, desc, and } from "drizzle-orm";
import {
  db,
  ensureMigrated,
  fellowshipSessions,
  groups,
  cohorts,
  participants,
} from "@/db";
import { getCurrentParticipant, myGroups } from "@/lib/auth";
import { SiteHeader } from "@/components/site-header";
import { FacilitatorSessionForm } from "./facilitator-session-form";
import { EditSession, GroupMeetLink } from "./session-tools";
import { effectiveDates } from "@/lib/cohort-dates";
import { googleCalendarConnected } from "@/lib/google-calendar";

export const dynamic = "force-dynamic";

export default async function SessionsPage() {
  await ensureMigrated();
  const me = await getCurrentParticipant().catch(() => null);
  if (!me) redirect("/auth/login?next=/sessions");
  if (me.role !== "facilitator" && me.role !== "admin") redirect("/materials");

  const isAdmin = me.role === "admin";

  // Get all groups (admin) or the groups this facilitator leads (can be several)
  const allGroups = (
    await db
      .select({ id: groups.id, name: groups.name, timing: groups.timing, dates: groups.dates, cohortStart: cohorts.startDate })
      .from(groups)
      .leftJoin(cohorts, eq(cohorts.name, groups.cohort))
  ).map((g) => ({ ...g, dates: effectiveDates(g, g.cohortStart).dates }));
  const ownGroupIds = new Set((await myGroups(me)).map((g) => g.id));

  // Get all facilitators for the form
  const facilitators = await db
    .select({ id: participants.id, name: participants.name })
    .from(participants)
    .where(eq(participants.role, "facilitator"));

  // Sessions: admin sees all, facilitator sees sessions for their group
  const sessionRows = await db
    .select({
      id: fellowshipSessions.id,
      title: fellowshipSessions.title,
      scheduledAt: fellowshipSessions.scheduledAt,
      meetLink: fellowshipSessions.meetLink,
      groupId: fellowshipSessions.groupId,
      groupName: groups.name,
      facilitatorId: fellowshipSessions.facilitatorId,
    })
    .from(fellowshipSessions)
    .leftJoin(groups, eq(groups.id, fellowshipSessions.groupId))
    .orderBy(desc(fellowshipSessions.scheduledAt));

  // Filter to facilitator's group unless admin
  const relevantSessions = isAdmin
    ? sessionRows
    : sessionRows.filter((s) => (s.groupId && ownGroupIds.has(s.groupId)) || s.facilitatorId === me.id);

  const now = new Date();
  const upcoming = relevantSessions.filter((s) => s.scheduledAt >= now);
  const past = relevantSessions.filter((s) => s.scheduledAt < now);

  const fmt = (d: Date) =>
    new Date(d).toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

  return (
    <div className="min-h-screen graph-paper">
      <SiteHeader user={{ name: me.name, role: me.role, groupId: me.groupId }} />

      <div className="page-column">
      <main className="max-w-2xl mx-auto px-6 py-10 space-y-8">
        <div>
          <h1 className="text-2xl font-semibold" style={{ color: "var(--text-primary)" }}>Sessions</h1>
          <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
            Schedule and manage group sessions.
          </p>
        </div>

        {/* Sessions are created automatically per group; facilitators add the link */}
        {!isAdmin && ownGroupIds.size > 0 && (
          <section className="card-ean space-y-4 p-5">
            <div>
              <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>Your groups&apos; sessions</h2>
              <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
                Your five sessions per group are created automatically from the cohort start date and your group&apos;s
                day &amp; time. Add the meeting link once for all sessions; use Edit on a session to move it.
              </p>
            </div>
            {allGroups.filter((g) => ownGroupIds.has(g.id)).map((g) => {
              const links = [...new Set(upcoming.filter((x) => x.groupId === g.id).map((x) => x.meetLink ?? ""))];
              return <GroupMeetLink key={g.id} groupId={g.id} groupName={g.name} current={links.length === 1 ? links[0] : ""} />;
            })}
          </section>
        )}

        {/* Schedule new session */}
        <section
          className="rounded-2xl p-5"
          style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}
        >
          <h2 className="text-base font-semibold mb-4" style={{ color: "var(--text-primary)" }}>
            {isAdmin ? "Schedule a new session" : "Add an extra session"}
          </h2>
          <FacilitatorSessionForm
            groups={(isAdmin ? allGroups : allGroups.filter((g) => ownGroupIds.has(g.id))).map((g) => ({
              id: g.id,
              name: g.name,
              timing: g.timing,
              dates: g.dates,
              // Days that already have a session, so the default date skips them (Amsterdam time).
              plannedDays: sessionRows
                .filter((x) => x.groupId === g.id)
                .map((x) => x.scheduledAt.toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" })),
            }))}
            facilitators={facilitators}
            defaultGroupId={me.groupId ?? ""}
            defaultFacilitatorId={me.id}
            googleConfigured={await googleCalendarConnected()}
          />
        </section>

        {/* Upcoming */}
        {upcoming.length > 0 && (
          <section>
            <h2 className="text-sm font-semibold mb-3 uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
              Upcoming ({upcoming.length})
            </h2>
            <div className="space-y-2">
              {upcoming.map((s) => (
                <div
                  key={s.id}
                  className="rounded-xl p-4 flex flex-wrap items-center justify-between gap-3"
                  style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xl">📅</span>
                    <div>
                      <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>{s.title}</p>
                      <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>{fmt(s.scheduledAt)}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {s.groupName && (
                      <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: "rgba(22,135,156,0.1)", color: "var(--color-ea-teal)" }}>
                        {s.groupName}
                      </span>
                    )}
                    <EditSession key={`${s.id}-${s.meetLink ?? ""}-${s.scheduledAt.toISOString()}`} id={s.id} scheduledAt={s.scheduledAt.toISOString()} meetLink={s.meetLink} />
                    {s.meetLink && (
                      <a
                        href={s.meetLink}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs px-3 py-1.5 rounded-lg font-semibold text-white"
                        style={{ background: "var(--color-ea-teal)" }}
                      >
                        Join →
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Past */}
        {past.length > 0 && (
          <section>
            <h2 className="text-sm font-semibold mb-3 uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
              Past ({past.length})
            </h2>
            <div className="space-y-2">
              {past.map((s) => (
                <div
                  key={s.id}
                  className="rounded-xl p-4 flex items-center justify-between gap-3 opacity-60"
                  style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xl">✅</span>
                    <div>
                      <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>{s.title}</p>
                      <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>{fmt(s.scheduledAt)}</p>
                    </div>
                  </div>
                  {s.groupName && (
                    <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: "var(--bg-hover)", color: "var(--text-muted)" }}>
                      {s.groupName}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {upcoming.length === 0 && past.length === 0 && (
          <div className="text-center py-12" style={{ color: "var(--text-muted)" }}>
            <p className="text-sm">No sessions yet. Schedule your first one above.</p>
          </div>
        )}
      </main>
      </div>
    </div>
  );
}
