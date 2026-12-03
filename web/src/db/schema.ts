// drizzle-kit loads this file directly, so use relative imports only.
import {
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

export const talks = pgTable(
  "talks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(),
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
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("talks_user_id_idx").on(table.userId),
    // Target of the takes foreign key, which ties a take to its talk's owner.
    unique("talks_id_user_id_unique").on(table.id, table.userId),
  ],
);

export const TAKE_KINDS = ["talk", "practice", "onboarding"] as const;
export const TAKE_STATUSES = ["uploaded"] as const;

export const takes = pgTable(
  "takes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(),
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
