// drizzle-kit loads this file directly, so use relative imports only.
import {
  bigint,
  boolean,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { TALK_TYPES } from "../talks/schema";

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

export const TAKE_KINDS = ["talk", "practice", "onboarding"] as const;
export const TAKE_STATUSES = ["uploaded"] as const;

export const takes = pgTable(
  "takes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    talkId: uuid("talk_id"),
    kind: text("kind", { enum: TAKE_KINDS }).notNull(),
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
    // A null `talkId` is not checked; otherwise the talk must be the same user's.
    foreignKey({
      columns: [table.talkId, table.userId],
      foreignColumns: [talks.id, talks.userId],
    }).onDelete("cascade"),
  ],
);

export type Talk = typeof talks.$inferSelect;
export type Take = typeof takes.$inferSelect;
export type User = typeof user.$inferSelect;
