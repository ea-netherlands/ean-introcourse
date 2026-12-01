/**
 * PATCH  /api/admin/groups/[id] — update group timing, name, cohort, or active status.
 * When active is set to false, all participants in the group are marked as "completed" (graduated).
 * DELETE /api/admin/groups/[id] — permanently remove an empty group.
 */
import { NextRequest, NextResponse } from "next/server";
import { and, eq, count, ne } from "drizzle-orm";
import { cohortKey } from "@/app/admin/groups/cohort";
import { syncGroupSessions } from "@/lib/session-sync";
import { deleteGroupCalendar } from "@/lib/calendar-sync";
import { cleanWhatsappUrl } from "@/lib/whatsapp";
import { db, groups, participants, fellowshipSessions, ensureMigrated } from "@/db";

interface Context { params: Promise<{ id: string }> }

export async function PATCH(req: NextRequest, { params }: Context) {
  await ensureMigrated();
  const { id } = await params;
  const body = await req.json().catch(() => ({}));

  const update: Record<string, unknown> = {};
  if ("name" in body && body.name?.trim()) update.name = body.name.trim();
  if ("cohort" in body) update.cohort = cohortKey(typeof body.cohort === "string" ? body.cohort : null) || null;
  if ("timing" in body) update.timing = body.timing || null;
  // Slot booking settings (see src/lib/slots.ts)
  if ("dates" in body) {
    const dates = Array.isArray(body.dates) ? body.dates.filter((d: unknown) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)) : [];
    update.dates = dates.length ? [...dates].sort() : null;
  }
  if ("facilitatorId" in body) update.facilitatorId = body.facilitatorId || null;
  if ("language" in body) update.language = ["nl", "en", "both"].includes(body.language) ? body.language : null;
  if ("format" in body) update.format = ["online", "hybrid", "in_person"].includes(body.format) ? body.format : null;
  if ("location" in body) update.location = typeof body.location === "string" && body.location.trim() ? body.location.trim() : null;
  if ("capacity" in body) {
    const n = Number(body.capacity);
    update.capacity = body.capacity === null || body.capacity === "" || !Number.isFinite(n) ? null : Math.max(0, Math.floor(n));
  }
  if ("bookable" in body) update.bookable = Boolean(body.bookable);
  if ("whatsappUrl" in body) {
    try { update.whatsappUrl = cleanWhatsappUrl(body.whatsappUrl); }
    catch (err) { return NextResponse.json({ error: (err as Error).message }, { status: 400 }); }
  }
  if ("active" in body) {
    update.active = Boolean(body.active);
    // Deactivating a group graduates its participants. Facilitators (and admins) keep their
    // status, otherwise they'd lose the facilitator guide and can't lead a next group.
    if (body.active === false) {
      await db
        .update(participants)
        .set({ status: "completed" })
        .where(and(eq(participants.groupId, id), eq(participants.role, "participant")));
    }
  }

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  const [group] = await db.select({ id: groups.id, facilitatorId: groups.facilitatorId }).from(groups).where(eq(groups.id, id)).limit(1);
  if (!group) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await db.update(groups).set(update).where(eq(groups.id, id));

  // The facilitator chosen for a group leads it (groups.facilitator_id gives access, so one
  // facilitator can lead several groups). If they have no group of their own yet, this one
  // also becomes their main group (participants.groupId), used for their menu links.
  // Replaced facilitator: if this was their own group (participants.groupId), take it away
  // (or move them to another group they still lead), so they no longer have access.
  if ("facilitatorId" in update && group.facilitatorId && group.facilitatorId !== update.facilitatorId) {
    const [old] = await db.select({ id: participants.id, groupId: participants.groupId, role: participants.role }).from(participants).where(eq(participants.id, group.facilitatorId)).limit(1);
    if (old && old.role === "facilitator" && old.groupId === id) {
      const [other] = await db.select({ id: groups.id }).from(groups).where(and(eq(groups.facilitatorId, old.id), eq(groups.active, true), ne(groups.id, id))).limit(1);
      await db.update(participants).set({ groupId: other?.id ?? null }).where(eq(participants.id, old.id));
    }
  }
  if (typeof update.facilitatorId === "string") {
    const [fac] = await db
      .select({ id: participants.id, groupId: participants.groupId })
      .from(participants)
      .where(eq(participants.id, update.facilitatorId))
      .limit(1);
    if (fac && !fac.groupId) {
      await db.update(participants).set({ groupId: id }).where(eq(participants.id, fac.id));
    }
  }
  // Sessions follow the group (dates, time, facilitator): create/move them automatically.
  await syncGroupSessions(id);
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, { params }: Context) {
  await ensureMigrated();
  const { id } = await params;

  const [existing] = await db.select({ id: groups.id, googleEventId: groups.googleEventId }).from(groups).where(eq(groups.id, id)).limit(1);
  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const [{ value: memberCount }] = await db
    .select({ value: count() })
    .from(participants)
    .where(eq(participants.groupId, id));

  if (memberCount > 0) {
    return NextResponse.json(
      { error: `Move or remove this group's ${memberCount} participant(s) before deleting it.` },
      { status: 409 }
    );
  }

  // Sessions aren't deleted, just detached (fellowshipSessions.groupId has no cascade).
  await db.update(fellowshipSessions).set({ groupId: null }).where(eq(fellowshipSessions.groupId, id));

  await db.delete(groups).where(eq(groups.id, id));
  await deleteGroupCalendar(existing.googleEventId); // Google sends the guests a cancellation
  return NextResponse.json({ ok: true });
}
