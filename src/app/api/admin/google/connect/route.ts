/**
 * GET /api/admin/google/connect — "Connect Google" on /admin/google (admin only, via middleware).
 * Sends the admin to Google's sign-in page; Google returns to /api/admin/google/callback.
 * A random `state` in a short-lived cookie makes sure that callback really comes from this click.
 */
import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { googleAuthUrl, oauthConfigured } from "@/lib/google-calendar";
import { appUrl } from "@/lib/url";

const GOOGLE_STATE_COOKIE = "ean_google_oauth_state"; // also read in ../callback/route.ts

export async function GET() {
  if (!oauthConfigured()) {
    return NextResponse.redirect(appUrl("/admin/google?error=not_configured"), 303);
  }
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(googleAuthUrl(state, appUrl("/api/admin/google/callback")), 303);
  res.cookies.set(GOOGLE_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax", // sent along when Google redirects back (a top-level GET)
    secure: process.env.NODE_ENV === "production",
    path: "/api/admin/google",
    maxAge: 600,
  });
  res.headers.set("Cache-Control", "no-store");
  return res;
}
