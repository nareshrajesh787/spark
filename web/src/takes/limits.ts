// What a take may be. Safe to import from client code.
import {
  OPENING_MAX_MS,
  PRACTICE_MAX_MS,
  TALK_MAX_MS,
} from "@/recording/limits";

/** Largest audio file Spark stores. Check `blob.size` before uploading. */
export const MAX_TAKE_BYTES = 100 * 1024 * 1024;

/** Whether a size, as a client reports it, is one an upload could have. */
export const isUploadSize = (bytes: unknown): bytes is number =>
  typeof bytes === "number" &&
  Number.isInteger(bytes) &&
  bytes >= 1 &&
  bytes <= MAX_TAKE_BYTES;

/**
 * Opening attempts allowed in any 24 hours. Looping is the point of the drill,
 * so it has its own limit and can't use up the day's uploads and feedback.
 */
export const OPENING_DAILY_ATTEMPTS = 6;

export const OPENINGS_USED_UP =
  "That’s today’s opening attempts. More tomorrow.";

/** How long an upload token can be used to start an upload. */
export const UPLOAD_TOKEN_LIFETIME_MS = 10 * 60_000;

/** Recording space of one user, and of everyone together. */
export const USER_STORAGE_BYTES = 150 * 1024 * 1024;
export const SITE_STORAGE_BYTES = 800 * 1024 * 1024;

/** Uploads allowed in any 24 hours, for one user and for everyone together. */
export const USER_DAILY_UPLOADS = 20;
export const SITE_DAILY_UPLOADS = 60;

/**
 * How long an upload has to be saved as a take before its space is reclaimed:
 * the token's lifetime, and an hour for a slow upload to finish.
 */
export const GRANT_EXPIRY_MS = UPLOAD_TOKEN_LIFETIME_MS + 60 * 60_000;

/** The audio types Spark stores, with the file extension of each. */
export const TAKE_EXTENSIONS = {
  "audio/webm": "webm",
  "audio/mp4": "mp4",
  "audio/mpeg": "mp3",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
} as const;

export type TakeMimeType = keyof typeof TAKE_EXTENSIONS;

export const TAKE_MIME_TYPES = Object.keys(TAKE_EXTENSIONS) as [
  TakeMimeType,
  ...TakeMimeType[],
];

export const isTakeMimeType = (value: string): value is TakeMimeType =>
  Object.hasOwn(TAKE_EXTENSIONS, value);

/** Longest take of each kind. Onboarding takes are held to the practice limit. */
export const MAX_TAKE_MS = {
  talk: TALK_MAX_MS,
  practice: PRACTICE_MAX_MS,
  onboarding: PRACTICE_MAX_MS,
  opening: OPENING_MAX_MS,
} as const;

/** A recording stopped at the limit can measure slightly past it. */
export const DURATION_TOLERANCE_MS = 1000;
