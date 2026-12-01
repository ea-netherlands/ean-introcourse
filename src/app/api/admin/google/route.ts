/**
 * POST   /api/admin/google — sync every active group with Google Calendar now ("Sync now").
 * DELETE /api/admin/google — disconnect the Google account (events already sent stay in calendars).
 * Admin only (middleware).
 */
import { NextResponse } from "next/server";
import { disconnectGoogle, getGoogleAccess } from "@/lib/google-calendar";
import { syncAllCalendars } from "@/lib/calendar-sync";

export async function POST() {
  try {
    if (!(await getGoogleAccess())) {
      return NextResponse.json({ error: "Google isn't connected yet." }, { status: 400 });
    }
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Google sign-in failed." }, { status: 502 });
  }
  const result = await syncAllCalendars();
  return NextResponse.json({ ok: true, ...result });
}

export async function DELETE() {
  await disconnectGoogle();
  return NextResponse.json({ ok: true });
}
