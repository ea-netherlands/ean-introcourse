/**
 * google-calendar.ts — server-only. Talks to Google Calendar as the EA account (programmes@).
 *
 * Two ways to get access (pure `crypto` + fetch: `google-auth-library` breaks Turbopack):
 *
 * 1. "Connect Google" (recommended). An admin signs in once as programmes@ at /admin/google; the
 *    refresh token is stored in `google_connection` and events go into that account's own calendar.
 *    Needs a Google Cloud OAuth client (type "Web application", consent screen "Internal"):
 *      GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET
 *    Redirect URI to register: <APP_URL>/api/admin/google/callback
 *
 * 2. Service account with domain-wide delegation (older setup, needs a Workspace super admin):
 *      GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_SERVICE_ACCOUNT_KEY, GOOGLE_CALENDAR_ID
 *
 * For local tests only (ignored in production) the Google endpoints can point at a mock server:
 *   GOOGLE_TEST_AUTH_URL, GOOGLE_TEST_TOKEN_URL, GOOGLE_TEST_API_BASE
 */

import { createSign } from "crypto";
import { eq } from "drizzle-orm";
import { db, ensureMigrated, googleConnection } from "@/db";
import { SESSION_DURATION_MINUTES } from "@/lib/calendar";

const CONNECTION_ID = "main";
export const GOOGLE_SCOPES = "openid email https://www.googleapis.com/auth/calendar.events";

function testOverride(name: string): string | undefined {
  return process.env.NODE_ENV !== "production" ? process.env[name] || undefined : undefined;
}
const authEndpoint = () => testOverride("GOOGLE_TEST_AUTH_URL") ?? "https://accounts.google.com/o/oauth2/v2/auth";
const tokenEndpoint = () => testOverride("GOOGLE_TEST_TOKEN_URL") ?? "https://oauth2.googleapis.com/token";
const apiBase = () => testOverride("GOOGLE_TEST_API_BASE") ?? "https://www.googleapis.com";
const revokeEndpoint = () => (testOverride("GOOGLE_TEST_TOKEN_URL") ? `${tokenEndpoint()}/revoke` : "https://oauth2.googleapis.com/revoke");

export class GoogleApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// ── Configuration & connection ───────────────────────────────────────────────

/** True when the OAuth client for "Connect Google" is set up (env vars). */
export function oauthConfigured(): boolean {
  return !!(process.env.GOOGLE_OAUTH_CLIENT_ID && process.env.GOOGLE_OAUTH_CLIENT_SECRET);
}

function serviceAccountConfigured(): boolean {
  return !!(
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY &&
    process.env.GOOGLE_CALENDAR_ID
  );
}

export async function getGoogleConnection() {
  await ensureMigrated();
  const [row] = await db.select().from(googleConnection).where(eq(googleConnection.id, CONNECTION_ID)).limit(1);
  return row ?? null;
}

/** True when the site can create events (connected account, or the service account). */
export async function googleCalendarConnected(): Promise<boolean> {
  if (serviceAccountConfigured()) return true;
  return oauthConfigured() && !!(await getGoogleConnection());
}

/** The Google sign-in page for "Connect Google". */
export function googleAuthUrl(state: string, redirectUri: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_OAUTH_CLIENT_ID!,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GOOGLE_SCOPES,
    access_type: "offline", // gives a refresh token, so the site keeps access
    prompt: "consent", // always return a refresh token, also when reconnecting
    include_granted_scopes: "true",
    state,
  });
  return `${authEndpoint()}?${params}`;
}

/** Exchange the code from Google's redirect for a refresh token and store the connection. */
export async function connectWithCode(code: string, redirectUri: string): Promise<{ email: string | null }> {
  const res = await fetch(tokenEndpoint(), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_OAUTH_CLIENT_ID!,
      client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET!,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    refresh_token?: string; access_token?: string; expires_in?: number; id_token?: string; scope?: string; error?: string;
  };
  if (!res.ok || !data.refresh_token) {
    throw new Error(data.error ? `Google said: ${data.error}` : "Google did not give the site lasting access. Please try again.");
  }
  if (data.scope && !data.scope.includes("calendar.events")) {
    throw new Error("Calendar access was not granted. Please tick the calendar permission when you connect.");
  }
  // The id_token comes straight from Google over TLS, so its payload can be read as is.
  let email: string | null = null;
  try {
    const payload = JSON.parse(Buffer.from((data.id_token ?? "").split(".")[1] ?? "", "base64url").toString("utf8"));
    email = typeof payload.email === "string" ? payload.email.toLowerCase() : null;
  } catch { /* no email: fine */ }

  await ensureMigrated();
  await db.delete(googleConnection).where(eq(googleConnection.id, CONNECTION_ID));
  await db.insert(googleConnection).values({ id: CONNECTION_ID, email, refreshToken: data.refresh_token });
  cached = data.access_token
    ? { key: data.refresh_token, token: data.access_token, exp: Date.now() + (data.expires_in ?? 3600) * 1000 }
    : null;
  return { email };
}

/** Forget the connected account (and ask Google to revoke the access). Events stay in the calendar. */
export async function disconnectGoogle(): Promise<void> {
  const row = await getGoogleConnection();
  if (!row) return;
  await fetch(revokeEndpoint(), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: row.refreshToken }),
  }).catch(() => null);
  await db.delete(googleConnection).where(eq(googleConnection.id, CONNECTION_ID));
  cached = null;
}

/** Remember the outcome of the last sync for the admin page. */
export async function recordSyncResult(error: string | null): Promise<void> {
  await ensureMigrated();
  const now = new Date();
  await db
    .update(googleConnection)
    .set(error ? { lastError: error.slice(0, 500), lastErrorAt: now } : { lastSyncAt: now, lastError: null, lastErrorAt: null })
    .where(eq(googleConnection.id, CONNECTION_ID));
}

// ── Access tokens ────────────────────────────────────────────────────────────

let cached: { key: string; token: string; exp: number } | null = null;

/** Access to the EA calendar, or null when Google isn't set up (everything then works without it). */
export async function getGoogleAccess(): Promise<{ token: string; calendarId: string } | null> {
  if (oauthConfigured()) {
    const row = await getGoogleConnection();
    if (row) {
      if (cached && cached.key === row.refreshToken && cached.exp > Date.now() + 60_000) {
        return { token: cached.token, calendarId: "primary" };
      }
      const res = await fetch(tokenEndpoint(), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: process.env.GOOGLE_OAUTH_CLIENT_ID!,
          client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET!,
          refresh_token: row.refreshToken,
          grant_type: "refresh_token",
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
      if (!res.ok || !data.access_token) {
        throw new GoogleApiError(
          res.status,
          data.error === "invalid_grant"
            ? "The Google connection expired or was removed. Reconnect it under Admin → Google Calendar."
            : `Google sign-in failed (${data.error ?? res.status}).`
        );
      }
      cached = { key: row.refreshToken, token: data.access_token, exp: Date.now() + (data.expires_in ?? 3600) * 1000 };
      return { token: data.access_token, calendarId: "primary" };
    }
  }
  if (serviceAccountConfigured()) {
    return { token: await serviceAccountToken(), calendarId: process.env.GOOGLE_CALENDAR_ID! };
  }
  return null;
}

/** Mint a signed JWT for the service account (domain-wide delegation) and exchange it. */
async function serviceAccountToken(): Promise<string> {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL!;
  const key = process.env.GOOGLE_SERVICE_ACCOUNT_KEY!.replace(/\\n/g, "\n"); // literal \n in env vars
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const claimSet = Buffer.from(
    JSON.stringify({
      iss: email,
      sub: process.env.GOOGLE_CALENDAR_ID, // impersonate the calendar owner
      scope: "https://www.googleapis.com/auth/calendar.events",
      aud: tokenEndpoint(),
      iat: now,
      exp: now + 3600,
    })
  ).toString("base64url");
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claimSet}`);
  const jwt = `${header}.${claimSet}.${signer.sign(key, "base64url")}`;
  const res = await fetch(tokenEndpoint(), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
  });
  if (!res.ok) throw new GoogleApiError(res.status, `Google token exchange failed ${res.status}: ${await res.text()}`);
  return ((await res.json()) as { access_token: string }).access_token;
}

// ── Calendar API ─────────────────────────────────────────────────────────────

/** Call the Calendar API on the EA calendar. `path` starts after /events (e.g. "", "/abc"). */
export async function calendarApi<T>(
  access: { token: string; calendarId: string },
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  query: Record<string, string> = {},
  body?: unknown
): Promise<T | null> {
  const qs = new URLSearchParams(query).toString();
  const url = `${apiBase()}/calendar/v3/calendars/${encodeURIComponent(access.calendarId)}/events${path}${qs ? `?${qs}` : ""}`;
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${access.token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let message = text;
    try { message = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? text; } catch { /* plain text */ }
    throw new GoogleApiError(res.status, `Google Calendar ${res.status}: ${message.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

export interface CreatedMeetEvent {
  eventId: string;
  meetLink: string;
  calendarLink: string;
}

/**
 * Create a single Google Calendar event with its own Meet link (the "Create a Google Meet"
 * option when planning a session by hand). Returns null when Google isn't set up.
 */
export async function createMeetEvent(opts: {
  title: string;
  startAt: Date;
  durationMinutes?: number;
  description?: string;
}): Promise<CreatedMeetEvent | null> {
  const access = await getGoogleAccess();
  if (!access) return null;
  const { title, startAt, durationMinutes = SESSION_DURATION_MINUTES, description } = opts;
  const endAt = new Date(startAt.getTime() + durationMinutes * 60_000);
  const data = await calendarApi<{ id: string; htmlLink: string; hangoutLink?: string }>(
    access,
    "POST",
    "",
    { conferenceDataVersion: "1" },
    {
      summary: title,
      ...(description ? { description } : {}),
      start: { dateTime: startAt.toISOString() },
      end: { dateTime: endAt.toISOString() },
      conferenceData: {
        createRequest: {
          requestId: `ean-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          conferenceSolutionKey: { type: "hangoutsMeet" },
        },
      },
    }
  );
  return data ? { eventId: data.id, meetLink: data.hangoutLink ?? "", calendarLink: data.htmlLink } : null;
}
