/**
 * GET /api/admin/google/callback?code=…&state=… — Google sends the admin back here after signing in.
 * Checks the state cookie, stores the connection, then puts every group into Google Calendar
 * (after the redirect, so the admin isn't kept waiting).
 */
import { NextRequest, NextResponse, after } from "next/server";
import { connectWithCode } from "@/lib/google-calendar";
import { syncAllCalendars } from "@/lib/calendar-sync";
import { appUrl } from "@/lib/url";

const STATE_COOKIE = "ean_google_oauth_state";

function back(query: string) {
  const res = NextResponse.redirect(appUrl(`/admin/google?${query}`), 303);
  res.cookies.set(STATE_COOKIE, "", { path: "/api/admin/google", maxAge: 0 });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const state = params.get("state");
  const expected = req.cookies.get(STATE_COOKIE)?.value;
  if (params.get("error")) return back("error=denied");
  if (!state || !expected || state !== expected) return back("error=state");
  const code = params.get("code");
  if (!code) return back("error=no_code");
  try {
    await connectWithCode(code, appUrl("/api/admin/google/callback"));
  } catch (err) {
    console.error("[google callback]", err);
    return back(`error=exchange&detail=${encodeURIComponent(err instanceof Error ? err.message.slice(0, 200) : "")}`);
  }
  after(() => syncAllCalendars().then(() => undefined));
  return back("connected=1");
}
