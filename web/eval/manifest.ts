// The list of recordings to evaluate with. See `README.md`.
import { z } from "zod";
import { DIMENSIONS } from "@/analysis/rubrics";
import { TALK_TYPES } from "@/talks/schema";

/** Inside the audio folder, whatever the manifest says. */
const file = z
  .string()
  .min(1)
  .refine((path) => !/^[/\\]|(^|[/\\])\.\.([/\\]|$)/.test(path), {
    message: "must be a path inside the audio folder",
  });

const count = z.number().nonnegative().optional();

/** Measured by hand: see `README.md` for how. */
const annotationsSchema = z.strictObject({
  durationMs: count,
  wordCount: count,
  speakingWpm: count,
  fillers: count,
  pauses: count,
  medianHz: count,
  rangeSemitones: count,
});

const takeSchema = z.strictObject({
  id: z.string().min(1),
  file,
  type: z.enum(TALK_TYPES),
  title: z.string().default("Untitled"),
  description: z.string().default(""),
  audience: z.string().default(""),
  script: z.string().default(""),
  goals: z.array(z.string()).default([]),
  timeLimitMinSec: z.number().positive().nullable().default(null),
  timeLimitMaxSec: z.number().positive().nullable().default(null),
  annotations: annotationsSchema.optional(),
});

const pairSchema = z.strictObject({
  better: z.string(),
  worse: z.string(),
  dimension: z.enum(DIMENSIONS),
});

const manifestSchema = z
  .strictObject({
    takes: z.array(takeSchema).min(1),
    pairs: z.array(pairSchema).default([]),
  })
  .superRefine(({ takes, pairs }, context) => {
    const ids = new Set(takes.map((take) => take.id));
    if (ids.size < takes.length) {
      context.addIssue({ code: "custom", message: "A take id is repeated" });
    }
    for (const id of pairs.flatMap((pair) => [pair.better, pair.worse])) {
      if (!ids.has(id)) {
        context.addIssue({
          code: "custom",
          message: `No take is called ${id}`,
        });
      }
    }
  });

export type Manifest = z.infer<typeof manifestSchema>;
export type EvalTake = Manifest["takes"][number];
export type Annotations = z.infer<typeof annotationsSchema>;
export type Pair = Manifest["pairs"][number];

export const parseManifest = (value: unknown): Manifest =>
  manifestSchema.parse(value);
