// drizzle-kit loads this file directly, so use relative imports only.
import {
  bigint,
  boolean,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import type { Coaching, Judgment } from "../analysis/judgments";
import type { Question } from "../analysis/questions";
import type { Transcribed } from "../analysis/providers/transcriber";
import type { Acoustics, Alignment, Measures } from "../analysis/types";
import { TALK_TYPES, WRAP_UP_RATINGS, type TalkType } from "../talks/schema";

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

const updatedAt = () =>
  timestamptz("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// `user`, `session`, `account` and `verification` are Better Auth's tables. The
// export and property names are what its Drizzle adapter looks up.
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  // Null only between a first Google sign-in and the date-of-birth step.
  birthDate: date("birth_date", { mode: "string" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Owner column: deleting the user deletes the row. */
const userId = () =>
  text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    token: text("token").notNull().unique(),
    expiresAt: timestamptz("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamptz("access_token_expires_at"),
    refreshTokenExpiresAt: timestamptz("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamptz("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

// Better Auth's request counters.
export const rateLimit = pgTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

/**
 * Accounts that must confirm their email address before a take is analysed:
 * those made with a password while mail was set up. Others are only asked.
 */
export const mustVerifyEmail = pgTable("must_verify_email", {
  userId: userId().primaryKey(),
});

/** Each time an account set how many days a week it means to practise. */
export const weeklyGoals = pgTable(
  "weekly_goals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    goal: integer("goal").notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("weekly_goals_user_id_idx").on(table.userId)],
);

/** An account's agreement to a version of the privacy page and terms. */
export const consents = pgTable(
  "consents",
  {
    userId: userId(),
    version: text("version").notNull(),
    acceptedAt: timestamptz("accepted_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.version] })],
);

export const talks = pgTable(
  "talks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    type: text("type", { enum: TALK_TYPES }).notNull().default("presentation"),
    audience: text("audience").notNull().default(""),
    script: text("script").notNull().default(""),
    goals: text("goals").array().notNull().default([]),
    timeLimitMinSec: integer("time_limit_min_sec"),
    timeLimitMaxSec: integer("time_limit_max_sec"),
    talkDate: date("talk_date", { mode: "string" }),
    hasQa: boolean("has_qa").notNull().default(true),
    /** Said after talk day; null until then. */
    wrapUpRating: text("wrap_up_rating", { enum: WRAP_UP_RATINGS }),
    wrapUpNote: text("wrap_up_note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("talks_user_id_idx").on(table.userId),
    // Target of the takes foreign key, which ties a take to its talk's owner.
    unique("talks_id_user_id_unique").on(table.id, table.userId),
  ],
);

/**
 * Accounts deleted lately, whose blob folders are swept once more after any
 * upload still under way has had time to land. No foreign key: the user is gone.
 */
export const deletedUsers = pgTable("deleted_users", {
  userId: text("user_id").primaryKey(),
  deletedAt: timestamptz("deleted_at").notNull().defaultNow(),
});

export const UPLOAD_GRANT_STATES = ["pending", "stored", "released"] as const;

/**
 * One row for each upload allowed, which the storage and daily limits count.
 * See `takes/quota.ts`. No foreign key: daily counts outlive deleted accounts.
 */
export const uploadGrants = pgTable(
  "upload_grants",
  {
    pathname: text("pathname").primaryKey(),
    userId: text("user_id").notNull(),
    bytes: bigint("bytes", { mode: "number" }).notNull(),
    state: text("state", { enum: UPLOAD_GRANT_STATES }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("upload_grants_user_id_idx").on(table.userId),
    index("upload_grants_created_at_idx").on(table.createdAt),
  ],
);

export const TAKE_KINDS = [
  "talk",
  "practice",
  "onboarding",
  /** An attempt at a talk's first seconds; never a run of the talk. */
  "opening",
] as const;
export const TAKE_STATUSES = ["uploaded"] as const;

export const takes = pgTable(
  "takes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    talkId: uuid("talk_id"),
    kind: text("kind", { enum: TAKE_KINDS }).notNull(),
    /** For a practice session, its entry in `practice/library.ts`. */
    promptId: text("prompt_id"),
    blobPathname: text("blob_pathname").notNull().unique(),
    mimeType: text("mime_type").notNull(),
    durationMs: integer("duration_ms").notNull(),
    status: text("status", { enum: TAKE_STATUSES })
      .notNull()
      .default("uploaded"),
    createdAt: createdAt(),
  },
  (table) => [
    index("takes_user_id_idx").on(table.userId),
    index("takes_talk_id_idx").on(table.talkId),
    // Target of the analyses foreign key, which ties an analysis to its owner.
    unique("takes_id_user_id_unique").on(table.id, table.userId),
    // A null `talkId` is not checked; otherwise the talk must be the same user's.
    foreignKey({
      columns: [table.talkId, table.userId],
      foreignColumns: [talks.id, talks.userId],
    }).onDelete("cascade"),
  ],
);

export const ANALYSIS_STATUSES = [
  "queued",
  "transcribing",
  "measuring",
  "judging",
  "done",
  "failed",
  "limited",
  "no-speech",
] as const;

/** The talk as it was when its take's analysis started. */
export type TalkSnapshot = {
  type: TalkType;
  title: string;
  description: string;
  audience: string;
  script: string;
  goals: string[];
  timeLimitMinSec: number | null;
  timeLimitMaxSec: number | null;
  talkDate: string | null;
  /** The take answers an audience question; it is not a run of the talk. */
  practice?: boolean;
  /** The take is an attempt at the talk's first seconds. */
  opening?: boolean;
  /** A practice session, which belongs to no talk, as the library had it. */
  drill?: {
    title: string;
    prompt: string;
    goal: string;
    /** False where delivery alone is judged. */
    content: boolean;
    /** Set where finishing on time is the point of the session. */
    timeLimitSec?: number;
  };
};

/** The analysis of a take, filled in step by step. Goes when the take does. */
export const analyses = pgTable(
  "analyses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    takeId: uuid("take_id").notNull().unique(),
    userId: userId(),
    status: text("status", { enum: ANALYSIS_STATUSES })
      .notNull()
      .default("queued"),
    /** Goes up with each retry; an earlier run's steps then do nothing. */
    run: integer("run").notNull().default(1),
    talk: jsonb("talk").$type<TalkSnapshot>().notNull(),
    acoustics: jsonb("acoustics").$type<Acoustics>(),
    transcript: jsonb("transcript").$type<Transcribed>(),
    measures: jsonb("measures").$type<Measures>(),
    alignment: jsonb("alignment").$type<Alignment>(),
    judgment: jsonb("judgment").$type<Judgment>(),
    coaching: jsonb("coaching").$type<Coaching>(),
    rubricVersion: text("rubric_version"),
    speechModel: text("speech_model"),
    languageModel: text("language_model"),
    /** The transcription under way or done at the provider, if any. */
    providerJobId: text("provider_job_id"),
    /** Set just before submitting, so that no one else submits as well. */
    submitClaimedAt: timestamptz("submit_claimed_at"),
    costUsd: doublePrecision("cost_usd").notNull().default(0),
    errorCode: text("error_code"),
    retryAfter: timestamptz("retry_after"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("analyses_user_id_idx").on(table.userId),
    foreignKey({
      columns: [table.takeId, table.userId],
      foreignColumns: [takes.id, takes.userId],
    }).onDelete("cascade"),
  ],
);

export const FIX_RATINGS = ["helpful", "not-right"] as const;
export type FixRating = (typeof FIX_RATINGS)[number];

/** Whether the speaker found a fix right. Goes when the take does. */
export const fixRatings = pgTable(
  "fix_ratings",
  {
    takeId: uuid("take_id").notNull(),
    userId: userId(),
    /** The fix's place in the take's feedback, from 0. */
    fixIndex: integer("fix_index").notNull(),
    rating: text("rating", { enum: FIX_RATINGS }).notNull(),
    /** Of the feedback that was rated. */
    rubricVersion: text("rubric_version"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    primaryKey({ columns: [table.takeId, table.fixIndex] }),
    index("fix_ratings_user_id_idx").on(table.userId),
    foreignKey({
      columns: [table.takeId, table.userId],
      foreignColumns: [takes.id, takes.userId],
    }).onDelete("cascade"),
  ],
);

/**
 * A question to the coach about a take, and its reply. The row is written before
 * the model is asked and only ever updated after, so a reply to a question
 * deleted meanwhile (with its take or its chat) is saved nowhere. Goes when the
 * take does.
 */
export const chatExchanges = pgTable(
  "chat_exchanges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The order asked in. */
    seq: integer("seq").notNull().generatedAlwaysAsIdentity(),
    takeId: uuid("take_id").notNull(),
    userId: userId(),
    question: text("question").notNull(),
    /** Null until the reply is over. */
    reply: text("reply"),
    createdAt: createdAt(),
  },
  (table) => [
    index("chat_exchanges_take_id_idx").on(table.takeId, table.seq),
    index("chat_exchanges_user_id_idx").on(table.userId),
    foreignKey({
      columns: [table.takeId, table.userId],
      foreignColumns: [takes.id, takes.userId],
    }).onDelete("cascade"),
  ],
);

/**
 * The questions a talk's audience may ask, one set for each talk. Goes when the
 * talk does.
 */
export const predictedQuestions = pgTable(
  "predicted_questions",
  {
    talkId: uuid("talk_id").primaryKey(),
    userId: userId(),
    questions: jsonb("questions").$type<Question[]>().notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("predicted_questions_user_id_idx").on(table.userId),
    foreignKey({
      columns: [table.talkId, table.userId],
      foreignColumns: [talks.id, talks.userId],
    }).onDelete("cascade"),
  ],
);

/**
 * What each run of an analysis may spend, which the monthly cap and the daily
 * limit count. See `analysis/limits.ts`. No foreign keys: spend, and any
 * transcript still to be deleted at the provider, outlive deletion.
 */
export const analysisCharges = pgTable(
  "analysis_charges",
  {
    /**
     * `{analysisId}:{run}`, so a run is charged once; a random id for a
     * one-off call.
     */
    id: text("id").primaryKey(),
    /** What the charge pays for. Only analyses count to the analysis limit. */
    kind: text("kind", { enum: ["analysis", "chat", "questions"] })
      .notNull()
      .default("analysis"),
    /** Not set for a one-off call. */
    analysisId: uuid("analysis_id"),
    takeId: uuid("take_id"),
    userId: text("user_id").notNull(),
    reservedUsd: doublePrecision("reserved_usd").notNull(),
    spentUsd: doublePrecision("spent_usd").notNull().default(0),
    /** Paid calls begun whose cost hasn't been recorded. */
    openCalls: integer("open_calls").notNull().default(0),
    /** Some call's real cost will never be known. */
    unknown: boolean("unknown").notNull().default(false),
    /** The run is over. */
    settled: boolean("settled").notNull().default(false),
    providerJobId: text("provider_job_id"),
    /**
     * The take's length as the server measured it, which the account's monthly
     * allowance counts. Null for one-off calls.
     */
    audioMs: integer("audio_ms"),
    /** The length the provider billed, when more than was measured. */
    billedMs: doublePrecision("billed_ms"),
    /** Deleting the least lately tried first, so no failure holds up others. */
    jobRemovalTriedAt: timestamptz("job_removal_tried_at"),
    jobRemovedAt: timestamptz("job_removed_at"),
    createdAt: createdAt(),
  },
  (table) => [
    index("analysis_charges_user_id_idx").on(table.userId, table.createdAt),
    index("analysis_charges_created_at_idx").on(table.createdAt),
    index("analysis_charges_analysis_id_idx").on(table.analysisId),
  ],
);

export type Analysis = typeof analyses.$inferSelect;
export type AnalysisCharge = typeof analysisCharges.$inferSelect;
export type Talk = typeof talks.$inferSelect;
export type Take = typeof takes.$inferSelect;
export type User = typeof user.$inferSelect;
