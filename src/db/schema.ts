import {
  pgTable,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// ---------- groups ----------
// A fellowship cohort (e.g. "Cohort 2025-Q3"). Participants belong to one group.

export const groups = pgTable("groups", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  cohort: text("cohort"), // e.g. "Cohort 2025-Q3"
  // Which weekly timeslot this group meets at (one of the 4 from the application form)
  timing: text("timing"), // "monday_1730" | "monday_1930" | "thursday_1730" | "thursday_1930"
  // When active=false the group is archived: participants become graduates, no new sessions
  active: boolean("active").default(true).notNull(),
  // ── Slot booking (migration 0011): a group can be offered as a slot on /apply ──
  dates: jsonb("dates").$type<string[]>(), // the session dates, "YYYY-MM-DD"
  facilitatorId: text("facilitator_id"), // FK participants(id) ON DELETE SET NULL (in SQL)
  language: text("language"), // "nl" | "en" | "both"
  format: text("format"), // "online" | "hybrid" | "in_person"
  location: text("location"), // address/city for hybrid or in-person slots
  capacity: integer("capacity"), // places available to applicants
  bookable: boolean("bookable").default(false).notNull(), // shown on /apply
  // ── Google Calendar (migration 0015, src/lib/calendar-sync.ts) ──
  googleEventId: text("google_event_id"), // the group's event series in the EA calendar
  googleMeetLink: text("google_meet_link"), // the Meet link Google made for that series
  googleSyncedHash: text("google_synced_hash"), // title/description/location last sent (no repeat update emails)
  whatsappUrl: text("whatsapp_url"), // the group's WhatsApp link on the start page (migration 0016)
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- participants ----------
// A fellowship participant or facilitator.

export const participants = pgTable(
  "participants",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    name: text("name").notNull(),

    // "participant" = fellowship participant; "facilitator" = can access /admin.
    // "admin" is read by the UI (see /sessions, /account, sidebar) but is not
    // yet granted anywhere — no code path assigns it. Postgres stores this as
    // plain text with no CHECK constraint, so this list is a TS narrowing only.
    role: text("role", { enum: ["participant", "facilitator", "admin"] })
      .notNull()
      .default("participant"),

    // Password (set during onboarding for participants, at signup for facilitators)
    passwordHash: text("password_hash"),

    // Profile
    bio: text("bio"),
    avatarUrl: text("avatar_url"),
    linkedinUrl: text("linkedin_url"), // shown on their profile (migration 0016)
    // WhatsApp link on their start page, set by an admin (overrides group/community, src/lib/whatsapp.ts)
    whatsappUrl: text("whatsapp_url"),

    // Timeslot availability e.g. ["early_monday","late_thursday"]
    availability: jsonb("availability").$type<string[]>(),

    groupId: text("group_id").references(() => groups.id),
    status: text("status", { enum: ["pending", "active", "completed"] })
      .notNull()
      .default("pending"),

    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [uniqueIndex("participants_email_idx").on(t.email)]
);

// ---------- modules ----------
// A content module (one week of reading materials + exercises).

export const modules = pgTable("modules", {
  id: text("id").primaryKey(),
  slug: text("slug").unique().notNull(), // e.g. "week-1-intro"
  title: text("title").notNull(),
  orderIndex: integer("order_index").notNull(),
});

// ---------- lesson_progress ----------
// Per-lesson reading progress for an authenticated participant.
// lessonId is the scraped Circle content ID (e.g. "3644621").

export const lessonProgress = pgTable(
  "lesson_progress",
  {
    id: text("id").primaryKey(),
    participantId: text("participant_id")
      .notNull()
      .references(() => participants.id, { onDelete: "cascade" }),
    lessonId: text("lesson_id").notNull(), // scraped ID
    progressPct: integer("progress_pct").notNull().default(0),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("lp_participant_lesson_idx").on(t.participantId, t.lessonId),
    index("lp_participant_idx").on(t.participantId),
  ]
);

// ---------- progress ----------
// (Module-level, kept for future use)

export const progress = pgTable(
  "progress",
  {
    id: text("id").primaryKey(),
    participantId: text("participant_id")
      .notNull()
      .references(() => participants.id),
    moduleId: text("module_id")
      .notNull()
      .references(() => modules.id),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("progress_participant_module_idx").on(
      t.participantId,
      t.moduleId
    ),
    index("progress_participant_idx").on(t.participantId),
  ]
);

// ---------- exercise_responses ----------
// A participant's saved answers to module exercises.

export const exerciseResponses = pgTable(
  "exercise_responses",
  {
    id: text("id").primaryKey(),
    participantId: text("participant_id")
      .notNull()
      .references(() => participants.id),
    moduleId: text("module_id")
      .notNull()
      .references(() => modules.id),
    questionKey: text("question_key").notNull(),
    response: text("response"),
    submittedAt: timestamp("submitted_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("exercise_responses_participant_module_idx").on(
      t.participantId,
      t.moduleId
    ),
  ]
);

// ---------- lesson_responses ----------
// Quiz and exercise answers keyed by Circle lessonId (e.g. "3644621").
// Replaces the exercise_responses table which required a modules FK.

export const lessonResponses = pgTable(
  "lesson_responses",
  {
    id: text("id").primaryKey(),
    participantId: text("participant_id")
      .notNull()
      .references(() => participants.id, { onDelete: "cascade" }),
    lessonId: text("lesson_id").notNull(),     // Circle scraped lesson ID
    questionKey: text("question_key").notNull(), // "q1", "q2", exercise section index, etc.
    response: text("response"),
    submittedAt: timestamp("submitted_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("lr_participant_lesson_key_idx").on(t.participantId, t.lessonId, t.questionKey),
    index("lr_participant_idx").on(t.participantId),
    index("lr_lesson_idx").on(t.lessonId),
  ]
);

// ---------- applications ----------
// Stage 4: public sign-up applications for the fellowship.

export const applications = pgTable("applications", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  // Contact
  phone: text("phone"),
  linkedinUrl: text("linkedin_url"),
  city: text("city"),
  // Motivation & background (Typeform Q1, Q7, Q8)
  mainReason: jsonb("main_reason").$type<string[]>(),   // multi-select: why sign up
  promptedBy: text("prompted_by"),                       // Q7: short "what prompted you"
  motivation: text("motivation"),                        // Q8: long answer ~120 words
  // Background demographics (Q3–Q6)
  educationLevel: text("education_level"),
  careerStage: text("career_stage"),
  occupation: text("occupation"),
  workArea: text("work_area"),
  studyField: text("study_field"), // students answer this instead of occupation/workArea
  // Schedule preferences (Q9, Q10)
  availability: jsonb("availability"),                   // array of selected timeslot strings
  onlinePreference: text("online_preference"),           // "online"|"in_person"|"no_preference"
  language: text("language"),                            // "nl" | "en" | "both"
  // Discovery & consent (Q16, Q17)
  heardAbout: text("heard_about"),
  privacyConsent: boolean("privacy_consent"),
  // Legacy fields
  eaBackground: text("ea_background"),
  extraInfo: text("extra_info"),
  status: text("status", { enum: ["pending", "accepted", "rejected"] })
    .notNull()
    .default("pending"),
  // Slot booking (migration 0011): first choice holds a place; 2nd/3rd are back-ups.
  slotId: text("slot_id"), // FK groups(id) ON DELETE SET NULL (in SQL)
  slotChoice2: text("slot_choice_2"),
  slotChoice3: text("slot_choice_3"),
  submittedAt: timestamp("submitted_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// ---------- fellowship_sessions ----------
// Stage 5: scheduled group discussion sessions.

export const fellowshipSessions = pgTable("fellowship_sessions", {
  id: text("id").primaryKey(),
  groupId: text("group_id").references(() => groups.id),
  facilitatorId: text("facilitator_id").references(() => participants.id),
  title: text("title").notNull(),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
  meetLink: text("meet_link"),
  agenda: text("agenda"),
  prepModuleId: text("prep_module_id").references(() => modules.id),
  // Automatic sessions (src/lib/session-sync.ts): course week 1-5, null for hand-made sessions.
  week: integer("week"),
  // Set when a facilitator/admin moved the date by hand: the sync then leaves the time alone.
  timeLocked: boolean("time_locked").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// ---------- session_attendance ----------
// Stage 5: who was invited and attended a session.

export const sessionAttendance = pgTable(
  "session_attendance",
  {
    sessionId: text("session_id")
      .notNull()
      .references(() => fellowshipSessions.id),
    participantId: text("participant_id")
      .notNull()
      .references(() => participants.id),
    inviteSentAt: timestamp("invite_sent_at", { withTimezone: true }),
    attended: boolean("attended"),
  },
  (t) => [
    uniqueIndex("session_attendance_pk").on(t.sessionId, t.participantId),
  ]
);

// ---------- login_tokens ----------
// Short-lived magic-link tokens (SHA-256 hashed, 30-min expiry, single-use).

export const loginTokens = pgTable("login_tokens", {
  id: text("id").primaryKey(),
  participantId: text("participant_id")
    .notNull()
    .references(() => participants.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// ---------- http_sessions ----------
// Long-lived session tokens stored in httpOnly cookies.

export const httpSessions = pgTable("http_sessions", {
  id: text("id").primaryKey(),
  participantId: text("participant_id")
    .notNull()
    .references(() => participants.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// ---------- group_posts ----------
// Stage 3: async discussion board per group, or general channel (groupId = null).

export const groupPosts = pgTable(
  "group_posts",
  {
    id: text("id").primaryKey(),
    // null = general channel visible to all participants
    groupId: text("group_id")
      .references(() => groups.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => participants.id),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("group_posts_group_idx").on(t.groupId)]
);

// ---------- group_post_replies ----------

export const groupPostReplies = pgTable(
  "group_post_replies",
  {
    id: text("id").primaryKey(),
    postId: text("post_id")
      .notNull()
      .references(() => groupPosts.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => participants.id),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("group_post_replies_post_idx").on(t.postId)]
);

// ---------- onboarding_tokens ----------
// Single-use tokens for completing the onboarding form after application acceptance.

export const onboardingTokens = pgTable("onboarding_tokens", {
  id: text("id").primaryKey(),
  participantId: text("participant_id")
    .notNull()
    .references(() => participants.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// ---------- email_log ----------
// Audit log of all outgoing emails.

export const emailLog = pgTable("email_log", {
  id: text("id").primaryKey(),
  toEmail: text("to_email").notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  kind: text("kind").notNull(),
  delivered: boolean("delivered").notNull().default(false),
  sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- lesson_comments ----------
// Comments under a lesson, visible to everyone in the same cohort (see src/lib/comments.ts).

export const lessonComments = pgTable(
  "lesson_comments",
  {
    id: text("id").primaryKey(),
    lessonId: text("lesson_id").notNull(),
    cohort: text("cohort").notNull(),
    authorId: text("author_id")
      .notNull()
      .references(() => participants.id, { onDelete: "cascade" }),
    parentId: text("parent_id"), // reply to another comment (FK with ON DELETE CASCADE in SQL)
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("lc_lesson_cohort_idx").on(t.lessonId, t.cohort, t.createdAt),
    index("lc_cohort_created_idx").on(t.cohort, t.createdAt),
  ]
);

// ---------- group_attendance / group_checklist ----------
// The facilitator tracker (was the "Checklists & trackers" spreadsheet), see src/lib/tracker.ts.

export const groupAttendance = pgTable(
  "group_attendance",
  {
    groupId: text("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
    participantId: text("participant_id").notNull().references(() => participants.id, { onDelete: "cascade" }),
    week: integer("week").notNull(), // 1-5
    status: text("status").notNull(), // "present" | "partly" | "absent"
    updatedBy: text("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("group_attendance_pk").on(t.groupId, t.participantId, t.week)]
);

export const groupChecklist = pgTable(
  "group_checklist",
  {
    groupId: text("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
    itemKey: text("item_key").notNull(), // "<task>@<phase>"
    doneBy: text("done_by"),
    doneAt: timestamp("done_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("group_checklist_pk").on(t.groupId, t.itemKey)]
);

// ---------- cohorts ----------
// Shared settings of a cohort (groups.cohort holds the name). start_date = YYYY-MM-DD.

export const cohorts = pgTable("cohorts", {
  name: text("name").primaryKey(),
  startDate: text("start_date"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- google_connection ----------
// The EA Google account an admin connected (one row, id "main"), see src/lib/google-calendar.ts.

export const googleConnection = pgTable("google_connection", {
  id: text("id").primaryKey(),
  email: text("email"),
  refreshToken: text("refresh_token").notNull(),
  connectedAt: timestamp("connected_at", { withTimezone: true }).defaultNow().notNull(),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  lastError: text("last_error"),
  lastErrorAt: timestamp("last_error_at", { withTimezone: true }),
});

// ---------- site_settings ----------
// Small admin-editable settings (key → value), e.g. the WhatsApp community link (src/lib/whatsapp.ts).

export const siteSettings = pgTable("site_settings", {
  key: text("key").primaryKey(),
  value: text("value"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
