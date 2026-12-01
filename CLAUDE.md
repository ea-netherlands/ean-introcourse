# EA Netherlands — Intro Fellowship Platform

Platform for the EA Netherlands intro course/fellowship: applicants apply, an admin accepts
them into cohort groups, participants work through 5 weeks of lessons (scraped from Circle)
with quizzes and exercises, facilitators plan weekly online sessions and follow their group.

- Repo: github.com/ea-netherlands/ean-introcourse — branch **`master`**
- **Live** at https://introcourse.effectiefaltruisme.nl (Vercel, deployed since 2026-09-09).
  Pushing to `master` deploys to production — treat every push as a release.
- Contact address everywhere in UI and emails: programmes@effectiefaltruisme.nl
- Course facts (confirmed 2026-11-05): 5 weeks, weekly 75-minute online discussions,
  ~3.5 h prep per week, free.

## Rules from the project owner

- `ean-office-main/` (sibling app, same org/toolchain) is **read-only reference** — never modify it.
- All UI text in **English** (the owner may write to you in Dutch; answer in their language).
- **No emoji in navigation.** (✅/❌ on quiz answers in the facilitator overview is wanted.)
- Navigation identical on every page. Facilitator nav: `Materials | My account | Group chat | Sessions | Overview`.
- **Ask before every `git push` and every production deploy.** Prefer a branch + PR.
  Feature pushes by the owner use title/description "extra functions [date]".
- The owner runs `npm run dev` themself in a visible terminal. Stop any dev server you start.
- Test changes in the browser after each batch, extensively.
- The owner is not deeply technical: explain backend/DB/infra in plain language.
- Admin UIs should be dense and fill the page; expect layout iteration from annotated screenshots.
- Don't read `.env.local` secrets to log in yourself; ask the owner to log in.

## Architecture

- **Framework:** Next.js 16 App Router + Turbopack, React 19, TypeScript strict (`@/*` → `./src/*`)
- **Database:** Drizzle ORM + PGlite (local dev, `data/introcourse-db/`) / Neon Postgres
  (production, via `DATABASE_URL`). `src/db/index.ts` picks the mode, lazily so PGlite never
  starts at build time, and exports `db`, `ensureMigrated` and `export * from "./schema"`.
- **Email:** Resend via `src/lib/email.ts` (falls back to console + `email_log` table when
  `RESEND_API_KEY` is absent). Reply-to is programmes@….
- **Styles:** Tailwind CSS v4 (no config file — `postcss.config.mjs` + `@theme`/`@utility` in
  `src/app/globals.css`) plus CSS variables (`--bg-page`, `--bg-card`, `--text-primary`,
  `--text-muted`, `--border`, `--color-ea-teal` = `#16879C`). Dark/light via `data-theme` on `<html>`.
- **Look = effectiefaltruisme.nl** (repo `ea-netherlands/ean-website`, Chakra UI; its quick course in
  `src/components/course/` is the model for our lesson pages). Stone (warm grey) neutrals, which
  `globals.css` puts into the `slate-*` names so existing classes follow; EA teal; Sentient headings at
  weight 500. Page frame (owner's choice, Nov 2026): `graph-paper` background (same recipe as the
  site) over the whole page, with content as cards (`card-ean`) directly on it; `.page-column` only
  centres at 64rem and is transparent. Shared chrome: `SiteHeader` (white,
  sticky, 32px EAN logo, role-based nav with EAN nav-item colours, theme toggle), `SiteFooter`
  (teal-800), `PublicShell` (header + paper + column + footer for login/apply/onboard/signup/graduated).
  Lessons: menu card fixed on the left (lg+), lesson text in its own card next to it; teal week
  eyebrow, 30/36px h1, prose at 18px/1.7.
  Building blocks: `card-ean` (12px radius, inset key shadow + soft lift), `badge-ean`, `btn-pill` +
  `btn-pill-primary`/`-secondary` (16px radius), `mark.marker` (max one per section). Logos in
  `public/images/logos/` (white variant in dark mode). Admin uses logo and palette but stays plain.
  The EAN site itself has no dark mode; ours is kept and mirrors the tokens.
- **Fonts:** self-hosted Atkinson Hyperlegible Next (body) + Sentient (headings), `src/app/fonts.ts`
- **Content:** scraped lesson JSON in `content/lessons/` (54 files,
  `{title, counter, url, html, images, files, videos, scrapedAt}`); `html` is injected via
  `dangerouslySetInnerHTML` in `src/app/materials/[slug]/[lessonId]/page.tsx`. There is no MDX
  pipeline — `content/modules/` does not exist; `src/lib/modules.ts` is vestigial (only its
  `ModuleFrontmatter` type is used). PDFs in `public/assets/files/`.
- **Re-scraping Circle:** `scripts/circle-scraper/` (see its README). `scrape.js` drives the
  user's own logged-in debug Chrome; `scrape-quiz-results.js` reads quiz questions plus Circle's
  "Correct" verdicts from a finished quiz's results page (Circle's Nov 2026 layout no longer
  exposes quiz questions to `scrape.js`). Last re-scrape 2026-11-19: 31 lessons and the week
  titles changed; quizzes were unchanged, so their old HTML stays (the site's quiz parser expects
  Circle's previous markup).
- **Cron:** `vercel.json` → `/api/cron/daily` at 06:00 UTC, guarded by `CRON_SECRET`.

## Key paths

| Path | Purpose |
|---|---|
| `src/db/schema.ts` | Drizzle schema for all tables |
| `src/db/index.ts` | DB connection (PGlite/Postgres dual mode), `ensureMigrated()` |
| `src/lib/lessons.ts` | `WEEK_DEFS`: 5 weeks / 54 lessons (7/9/13/15/10); reads `content/lessons/` |
| `src/lib/quiz-parser.ts`, `src/lib/exercise-parser.ts` | Parse quizzes/exercises out of Circle HTML at render time |
| `src/lib/quiz-answers.ts` | Correct answers + explanations (16 quizzes). 13 answers (quizzes 3644621, 3644695, 3779929, 3779931, 3779969) confirmed against Circle on 2026-11-19; the other 17 are still AI-inferred |
| `src/lib/auth.ts` | Magic links, password login, session cookie, `getCurrentParticipant()` |
| `src/lib/calendar.ts` | Google/Outlook/.ics links; `SESSION_DURATION_MINUTES = 75` |
| `src/lib/email.ts` | `sendEmail()` wrapper (Resend + console fallback) |
| `src/middleware.ts` | Admin password gate for `/admin/*` and `/api/admin/*` |
| `src/app/api/cron/daily/route.ts` | Daily cron job |
| `src/components/sidebar.tsx` | Participant/facilitator sidebar navigation |

## Commands

```bash
npm run dev          # run from THIS folder (process.cwd() must find content/lessons)
npm run db:migrate   # apply migrations (local PGlite, or Neon via DATABASE_URL)
npx tsc --noEmit     # typecheck (passes as of 2026-11-12)
```

- `npm run db:seed` is **broken** (`src/scripts/seed.ts` doesn't exist). Never seed production.
- `GET /api/dev/latest-email` (dev only, 403 in prod) returns links from the latest logged email —
  handy for magic-link/onboarding tests without a real inbox.
- Local `.env.local`: omit `DATABASE_URL` to use PGlite; set `APP_URL=http://localhost:3000`,
  otherwise magic-link/onboarding redirects go to the production domain.

## Database & migrations

- Migrations are **hand-written** SQL in `drizzle/NNNN_*.sql` (`drizzle-kit generate` needs a TTY).
  Separate statements with `--> statement-breakpoint`; prefer `ADD COLUMN IF NOT EXISTS`.
  Every file **must** also be added by hand to `drizzle/meta/_journal.json` or it is silently skipped.
- Existing: 0000–0016 (`0008_group_timing`, `0009_application_study_field`, `0010_lesson_comments`,
  `0011_slot_booking`, `0012_tracker`, `0013_clean_cohorts`, `0014_cohort_start`, `0015_google_calendar`, `0016_whatsapp_linkedin`). Ignore the stray
  `0000_new_the_fallen.sql` (not in the journal). Production build runs `db:migrate` first.
- `ensureMigrated()` caches per process → **restart the dev server after adding a migration**.
- PGlite allows **one process**: stop the dev server before `npm run db:migrate`.
- Tables: `participants` (role participant/facilitator/admin, status pending/active/completed,
  passwordHash, groupId, availability, bio, avatar_url, linkedin_url, whatsapp_url), `groups`, `applications`, `login_tokens`,
  `onboarding_tokens`, `http_sessions`, `lesson_progress`, `lesson_responses`, `group_posts`
  (`group_id` NULL = General chat), `group_post_replies`, `fellowship_sessions`,
  `session_attendance`, `email_log`, `google_connection`, `site_settings` (key/value). `exercise_responses` and `modules` are legacy/dead.
- IDs via `newId(prefix)` in `src/lib/ids.ts` (`p_`, `f_`, `fs_`, …).

## Auth

- Participants/facilitators: magic link (`/auth/login` → `/api/auth/send-link`; tokens SHA-256
  hashed, 30 min, single use) or password
  (`/api/auth/password-login`). Cookie `ean_fellowship_session`, 7 days.
- `/api/auth/send-link` answers `{ ok, status }` with `sent`, `unknown`, `pending` or
  `rate_limited`, and the login page explains each one ("your email is not yet known to us… apply
  here"). Revealing that an address is unknown is a deliberate choice by the programme team.
- Accounts with status `pending` cannot sign in by either method (no link is sent, and
  `/auth/verify` re-checks), and `getCurrentParticipant()` returns null for them, so an existing session
  stops working too; setting someone back to pending deletes their sessions. After signing in people return
  to `?next=` (only own paths, `safeNextPath()` in `src/lib/url.ts`). Admin "Send magic link" on a pending
  participant sends a new registration link instead. A replaced facilitator loses that group. Magic links are rate-limited to 3 per address per 15 min (counted in
  `email_log`).
- Forgot password: `/auth/forgot-password` → `/api/auth/forgot-password` emails a one-time link (a
  `login_tokens` token, 30 min, max 3 per 15 min, kind `password_reset`) to `/auth/reset-password`,
  which sets the password via `/api/auth/reset-password`, deletes the person's other sessions and signs
  them in. The login form remembers the last email + method in localStorage (`ean_last_login`) and has
  name/autocomplete attributes so password managers save it.
- Sign out: `POST /auth/logout` must redirect with **303** (a 307 repeats the POST on `/auth/login`,
  which is static in production and answers 405).
- Facilitators sign up at `/facilitator/signup` (status pending) and need admin approval
  (status → active) before they can log in. Admins can also add them at `/admin/facilitators`.
- Group pages/APIs use `await canAccessGroup()` (`src/lib/auth.ts`, **async** — never call it without
  `await`, a Promise is truthy): participants only see their own `participants.groupId`; facilitators
  also every group they lead (`groups.facilitator_id`, set under Groups → Set up), so one facilitator can
  lead several groups; role `admin` sees all. `myGroups(me)` lists them (primary group first) for the chat
  channels, the Overview switcher, the facilitator Sessions page and the guide-page checklists.
- Admin: one shared password from `ADMIN_PASSWORD`; the cookie `ean_admin_session` is a signed,
  8-hour session made and checked in `src/lib/admin-session.ts` (Web Crypto, so it also runs in
  middleware); `DELETE /api/admin/auth` logs out. `src/middleware.ts` protects `/admin/*`
  and `/api/admin/*` (401 JSON), except `/api/admin/auth` and `/api/admin/forgot-password`.
  `POST /api/admin/sessions` is also open to active facilitators; the route checks that itself.
- An early admin password was hardcoded and is in git history — production must use a different one.

## Features

- **Applicant:** `/apply` 4-step form based on the Typeform; "Other" options open a free-text
  field (stored as "Other: …"); students answer field of study (`applications.study_field`)
  instead of occupation/work area. Accepted applicants get a 7-day `/onboard?token=` link to
  confirm availability and set a password; finished participants are sent to `/graduated`.
- **Apply draft:** `/apply` keeps the answers (not the privacy tick) in localStorage (`ean_apply_draft`)
  while someone fills it in, restores them after a refresh or closed tab (with a "Start over" link) and
  clears them after a successful submit.
- **WhatsApp community** (migration 0016, `src/lib/whatsapp.ts`): introductions happen in WhatsApp, not the site chat
  (General + group channels stay). Step 2 of "Start here" (`/materials`) links to, most specific first, the person's own
  link (`participants.whatsapp_url`, admin participant page), their group's (`groups.whatsapp_url`, Groups → Set up) or
  the general community link (`site_settings` "whatsapp_community_url", admin homepage card, `PUT /api/admin/settings`).
  Only WhatsApp hosts are accepted (`cleanWhatsappUrl`); signed-out visitors don't see the link; `/api/slots` never
  returns it. Without any link step 2 falls back to the group chat.
- **LinkedIn** (`participants.linkedin_url`): shown on `/account`, the admin participant page and the facilitator's
  Overview member list; people set it themselves (Edit profile), facilitators at sign-up, and accepting an application
  copies the application form's LinkedIn. Only linkedin.com links (`cleanLinkedinUrl`).
- **Follow-up form:** finished participants are invited to the EAN Fellowship Typeform
  (`FOLLOW_UP_FORM_URL` in `src/components/follow-up-card.tsx`) on `/graduated`, on `/account` (status
  completed or all lessons done) and under the last lesson.
- **No account yet:** the login page sends unknown addresses to `/apply` with a clear button; the typed
  email is handed over in `sessionStorage` (`ean_apply_email`), never in the URL.
- **Participant:** `/materials/[slug]/[lessonId]` with progress bar, quizzes (locked after submit,
  score + explanations) and exercises; answers saved via `/api/exercises/submit` →
  `lesson_responses`. `/account` (profile, upcoming sessions + calendar links), `/chat`
  (the one chat for everyone: General + a channel per group, `?g=<groupId>`; switching shows a spinner and
  dims the messages). `/group/[groupId]` (the old message board) forwards to `/chat?g=`.
- **Slot booking:** a slot is a group with `dates`, `facilitator_id`, `language`, `format` (+ `location`),
  `capacity` and `bookable` (migration 0011). Admin sets them at `/admin/groups` (tab Set up). On `/apply` step 3
  applicants pick up to 3 slots in order (`SlotPicker`); the **1st choice books a place immediately**
  (`applications.slot_id`, claimed inside a transaction with `SELECT … FOR UPDATE` in
  `src/lib/slots.ts`), 2nd/3rd are back-ups (`slot_choice_2/3`). "None of these times" stays possible.
  The language and online/in-person questions come first and sort the slots: groups matching both are shown,
  the rest (marked "Other language"/"Other format"; hybrid and groups without a language fit everyone) sit
  behind "Show more"; chosen slots always stay visible; with no match at all, every slot is shown.
  Places taken = non-rejected applications with that slot_id, so rejecting/deleting frees the place.
  Accepting puts the participant into the slot's group. With no bookable slots the form falls back to
  the old time-slot question. Public list: `GET /api/slots`.
- **Cohort start & automatic sessions** (migration 0014): table `cohorts` (name = `groups.cohort`, `start_date`),
  set at the top of Groups → Set up (`PUT /api/admin/cohorts`). A group's dates = first weekday of its
  `timing` on/after the cohort start, then weekly ×5 (`src/lib/cohort-dates.ts`); `groups.dates` now only holds
  exceptions ("Follow the cohort dates again" clears them). `src/lib/session-sync.ts` creates one session per
  week (`fellowship_sessions.week`) for every active group with a facilitator + time, in Dutch time (DST-safe),
  adopts a hand-made session on the same day, moves sessions when dates change unless `time_locked` (set when
  someone moves a session by hand), and adds current members to upcoming sessions (reminders). Runs after group
  saves, start-date changes, accepting/assigning people and in `cron/daily`. Facilitators set one meeting link
  for all upcoming sessions or edit/move one (`/api/sessions/meet-link`, `PATCH /api/sessions/[id]`).
- **Lesson comments:** a "Discussion" card under every lesson (`src/components/lesson-comments.tsx`,
  API `/api/lessons/[lessonId]/comments[/commentId]`, table `lesson_comments`, migration 0010). Shared by the
  whole **cohort** (`groups.cohort`; a group without a cohort label is its own cohort), one level of
  replies, no notification emails (owner's choice). Delete: author, facilitator in the cohort, or role
  admin. Facilitators also see the latest cohort comments on `/group/[groupId]/overview`. Logic in
  `src/lib/comments.ts`.
- **Facilitator guide:** `/facilitator-guide` (active facilitators and role admin only; "Guide" in their
  header nav) embeds James's living Google Doc via its `/preview` URL, plus open/PDF links. Doc id in
  `src/lib/facilitator-guide.ts`, overridable with `FACILITATOR_GUIDE_DOC_ID`. The doc is shared
  "anyone with the link", so the page hides the link but the doc itself is not secret.
- **Tracker** (was the "Checklists & trackers" spreadsheet; `src/lib/tracker.ts`, migration 0012): per group
  attendance per week (`group_attendance`: present / partly / absent; partly = ½; % over the weeks marked;
  Strong ≥ 80, Moderate ≥ 60, Weak below) and a facilitator checklist per moment of the course
  (`group_checklist`, keys `task@phase`; tasks in `CHECKLIST_TASKS`, "Prepare the session" links to that
  week's section of the facilitator guide via Google Docs heading ids in `GUIDE_WEEK_HEADINGS`). Filled in by
  the group's facilitator on `/group/[groupId]/overview#tracker` (`GroupTracker` component); the guide page
  shows their open tasks for the current moment; admins see/correct every group at `/admin/tracker`.
  API `PUT /api/group/[groupId]/tracker` (facilitator of the group, role admin, or admin cookie).
- **Facilitator:** `/sessions` plan sessions (repeat 1–8 weeks, per-session descriptions,
  optional auto-created Google Meet); `/group/[groupId]/overview` student progress + answers.
- **Admin:** `/admin` dashboard with the step-by-step "How to run an Intro Course round" guide
  (`src/app/admin/course-guide.tsx`; keep it in step with the admin pages). Nav: Applications | Groups |
  Tracker | Participants | Facilitators | Sessions. Applications (bulk accept/reject, delete); participants (table with
  bulk select/delete, prev/next on detail, CSV export); **groups** = one page per cohort (`?cohort=`, picker
  + "New cohort") with tab **Set up** (`group-setup.tsx`: slot settings, name, cohort (move to another or a new cohort),
  close/reactivate, delete when empty; closing marks its participants completed, not its facilitator) and tab **Assign people**
  (`assign-people.tsx`, the old Form Groups matcher, limited to people without a group or in this cohort).
  `/admin/slots` and `/admin/form-groups` redirect there. Facilitators (one-click Approve, add directly);
  sessions (`?group=` picks a group: its details, a form for that group with "Plan N sessions" from
  the group's dates and time, and only its sessions; facilitators can only plan for their own groups). Status changes report failures (e.g. expired admin session)
  instead of a false "Saved".
- **Emails** (`src/lib/email.ts`; always `escapeHtml()` user text): application received (+ notice
  to `ADMIN_EMAIL`), acceptance, rejection (from the owner's "process & templates" docx), magic
  link (self-requested and admin-sent), password reset, admin forgot-password, and 24h session reminders from
  `cron/daily` (one per attendee, tracked in `session_attendance.invite_sent_at`; needs
  `CRON_SECRET` in production).
- **Google Calendar** (migration 0015): `src/lib/google-calendar.ts` (access; pure `crypto` + fetch — NOT
  `google-auth-library`, which breaks Turbopack) and `src/lib/calendar-sync.ts` (the sync). An admin connects
  programmes@ once at `/admin/google` (OAuth "Connect Google": `GOOGLE_OAUTH_CLIENT_ID/_SECRET`, consent screen
  Internal, redirect `<APP_URL>/api/admin/google/callback`; refresh token in table `google_connection`). The older
  service account + domain-wide delegation (`GOOGLE_SERVICE_ACCOUNT_*`, `GOOGLE_CALENDAR_ID`) still works as fallback.
  Every active group with automatic sessions gets **one recurring event series** (id `ean` + hex of the group id,
  `groups.google_event_id`) with an automatic Meet link (`groups.google_meet_link`, also filled into sessions
  without a link). Guests: facilitator, the group's participants, and **pending applications that booked the group
  as 1st choice** (reserved place; rejecting/deleting/moving removes them, Google emails a cancellation). Guests
  can't see each other. The site is the source of truth: `syncGroupCalendar()` compares and only changes what
  differs (sendUpdates=all); occurrence n = session week n (moved sessions become moved occurrences);
  title/description/location are only re-sent when their hash (`groups.google_synced_hash`) changes. It runs at
  the end of `syncGroupSessions` (so after group/cohort saves, accept, assign, cron) and after apply (via `after()`),
  reject, application/participant delete or move, session edits/deletes and meet-link changes; deleting a group
  cancels its series. Errors never break the request: they show on `/admin/google` and the admin homepage.
  Local tests: `GOOGLE_TEST_AUTH_URL/_TOKEN_URL/_API_BASE` point at a mock Google (ignored in production).
  Without Google everything works as before (links pasted by hand, the "Auto-create Google Meet" toggle disabled).

## Availability / time slots

One vocabulary everywhere: `src/lib/availability.ts` (`monday_1730`, `monday_1930`,
`thursday_1730`, `thursday_1930`, plus `other` on the apply form). Used by `/apply`, `/onboard`,
`groups.timing`, the Assign people matcher and all admin labels. Legacy values (`early_monday`…,
`monday_early`…) are translated by `normalizeSlot()` — don't add new vocabularies.

## Gotchas

- Stale `.next` cache causes random 404s / manifest errors → delete `.next` and restart. It grows
  to ~1 GB.
- `next.config.ts` sets the Turbopack root because of a lockfile in the parent folder.
- Theme init in `src/app/layout.tsx` must stay a native `<script dangerouslySetInnerHTML>` in
  `<head>`; `next/script beforeInteractive` breaks under Turbopack/React 19.
- Pass `Date` to client components as ISO strings; cookies can only be set in route handlers/server actions.
- Admin pages use hard-coded light colours because dark-mode `--bg-page` is `#020617`.
- Deleting a session must delete its `session_attendance` rows first (FK).
- Browser automation: `form_input` doesn't fire React `onChange`; `window.confirm()` is
  suppressed in the preview pane.

## Open work (as of 2026-11-12)

1. Production setup the owner must do: `CRON_SECRET` in Vercel (reminders), Resend domain
   verification for the From address, Google Calendar (OAuth client env vars + Connect at /admin/google),
   a new `ADMIN_PASSWORD`.
2. No dedicated privacy page (apply links to effectiefaltruisme.nl/privacy).
3. Smaller gaps: avatar is a URL, no upload; saved quiz answers
   aren't reloaded on revisit; `/api/materials/complete` is a stub; unused
   `exercise-form.tsx`/`lesson-exercise-form.tsx`; facilitators have no availability of their own;
   lesson pages are readable without logging in.
4. `quiz-answers.ts`: 17 answers in 11 quizzes are still AI-inferred (see Key paths) — owner
   should verify them, e.g. by completing those quizzes on Circle and running
   `scripts/circle-scraper/scrape-quiz-results.js`.
5. Google login: researched (Auth.js), not built; recommendation was to keep magic links.

Full chat exports from the original build live outside the repo
(`C:\intro-course-website\chatgeschiedenis\`); search them for the reasoning behind a decision.
