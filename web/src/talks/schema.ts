import { z } from "zod";

export const TALK_TYPES = [
  "presentation",
  "pitch",
  "competition",
  "interview",
  "toast",
  "custom",
] as const;

export type TalkType = (typeof TALK_TYPES)[number];

/** Whether a talk of this type usually ends with questions. */
const HAS_QA_BY_TYPE: Record<TalkType, boolean> = {
  presentation: true,
  pitch: true,
  interview: true,
  competition: false,
  toast: false,
  custom: false,
};

export const defaultHasQa = (type: TalkType) => HAS_QA_BY_TYPE[type];

/** A string Postgres can store: bounded, and free of NUL characters. */
const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine((value) => !value.includes("\u0000"), {
      message: "Must not contain NUL characters",
    });

const SCRIPT_MAX = 50_000;

export const scriptSchema = text(SCRIPT_MAX);

/** Why a script can't be saved, ready to show, or null if it can. */
export function scriptProblem(script: string): string | null {
  if (scriptSchema.safeParse(script).success) return null;
  return script.length > SCRIPT_MAX
    ? "Keep the script to 50,000 characters or fewer."
    : "The script has a hidden character that can’t be saved. Remove it and try again.";
}

/** How a talk went, against rehearsal. */
export const WRAP_UP_RATINGS = ["better", "same", "rougher"] as const;

export type WrapUpRating = (typeof WRAP_UP_RATINGS)[number];

export const WRAP_UP_NOTE_MAX = 500;

export const wrapUpSchema = z.object({
  rating: z.enum(WRAP_UP_RATINGS),
  note: z.string().trim().pipe(text(WRAP_UP_NOTE_MAX)),
});

const timeLimitSec = z.int32().positive().nullable().default(null);

export const talkInputSchema = z
  .object({
    title: z.string().trim().min(1).pipe(text(120)),
    description: text(2000).default(""),
    type: z.enum(TALK_TYPES).default("presentation"),
    audience: text(500).default(""),
    script: scriptSchema.default(""),
    goals: z.array(text(200)).max(20).default([]),
    timeLimitMinSec: timeLimitSec,
    timeLimitMaxSec: timeLimitSec,
    /** Calendar date as `YYYY-MM-DD`; past dates are allowed. */
    talkDate: z.iso
      .date()
      // ISO dates compare correctly as strings.
      .refine((value) => value >= "1900-01-01", {
        message: "Date must be 1900-01-01 or later",
      })
      .nullable()
      .default(null),
    /** Defaults from `type` when omitted. */
    hasQa: z.boolean().optional(),
  })
  .refine(
    ({ timeLimitMinSec: min, timeLimitMaxSec: max }) =>
      min === null || max === null || max >= min,
    {
      path: ["timeLimitMaxSec"],
      message: "Maximum time must not be less than minimum time",
    },
  )
  .transform((talk) => ({
    ...talk,
    hasQa: talk.hasQa ?? defaultHasQa(talk.type),
  }));

export type TalkInput = z.output<typeof talkInputSchema>;
