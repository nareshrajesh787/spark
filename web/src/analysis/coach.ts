// What to say to the speaker: one or two fixes, and what went well.
import { z } from "zod";
import { alignScript } from "./alignment";
import {
  askWithRepair,
  clampMoment,
  momentSchema,
  requireSpeech,
  type JudgeInput,
  type Judgment,
} from "./judge";
import type { Coaching } from "./judgments";
import {
  dataBlock,
  DATA_RULE,
  OPENING_RULE,
  PRACTICE_RULE,
  sessionRules,
  takeBlocks,
} from "./prompt";
import type { JsonModel } from "./providers/model";
import { DIMENSIONS, LEVEL_LABELS, PRESETS } from "./rubrics";
import type { Span } from "./types";

export type CoachInput = JudgeInput & {
  judgment: Judgment;
  /** Whole days until the talk; absent or null when no date is set. */
  daysUntilTalk?: number | null;
};

export type { Coaching };

const text = (max: number) => z.string().trim().min(1).max(max);

const replySchema = z.object({
  fixes: z
    .array(
      z.object({
        title: text(120),
        why: text(800),
        how: text(800),
        moment: momentSchema,
      }),
    )
    .min(1)
    .max(2),
  strengths: z
    .array(z.object({ text: text(500), moment: momentSchema }))
    .min(1)
    .max(3),
  otherIssues: z.array(text(300)).max(8),
});

const SHARED_RULES = [
  "Base statements about delivery on the measurements. Do not invent numbers or quotes. Give no overall score.",
  "Every fix and strength needs the moment that shows it: startMs and endMs in milliseconds within the take.",
  DATA_RULE,
];

function instructions({
  type,
  daysUntilTalk,
  talk: { practice, opening, drill },
}: Pick<CoachInput, "type" | "daysUntilTalk" | "talk">) {
  const preset = PRESETS[type];
  const weights = DIMENSIONS.map(
    (name) => `${name} ${Math.round(preset.weights[name] * 100)}%`,
  ).join(", ");
  const levels = `Levels run from 1 to 5: ${LEVEL_LABELS.join(", ")}.`;
  if (drill) {
    return [
      "You are a speech coach giving short feedback on one daily practice session.",
      ...sessionRules(drill),
      ...(drill.content
        ? []
        : [
            "This drill is about delivery alone. Do not comment on what was said, only on how.",
          ]),
      levels,
      "Give exactly one fix, the one that most helps the goal of the session: a short title, why it matters, and how to practise it next time. Give exactly one real strength. Leave otherIssues empty.",
      "Be direct, specific and encouraging, and speak to the speaker as you.",
      ...SHARED_RULES,
    ].join("\n\n");
  }
  return [
    ...(practice
      ? [
          `You are a speech coach giving feedback on one spoken answer from a speaker preparing this kind of talk: ${preset.label}.`,
          PRACTICE_RULE,
          "Every fix and strength is about answering a question aloud. Do not ask an answer to have a talk's opening, preview, sections or closing ask.",
        ]
      : opening
        ? [
            `You are a speech coach giving feedback on one attempt at the opening of this kind of talk: ${preset.label}.`,
            OPENING_RULE,
            "Every fix and strength is about how the talk begins.",
          ]
        : [
            `You are a speech coach giving feedback on one take of this kind of talk: ${preset.label}.`,
          ]),
    `${levels} What matters most here: ${weights}.`,
    ...(daysUntilTalk != null && daysUntilTalk >= 0
      ? [`The talk is in ${daysUntilTalk} days.`]
      : []),
    "Rank every issue by its impact on this audience and kind of talk, times how fixable it is before the talk or the next session. Give only the top one or two as fixes: a short title, why it matters, and how to practise it. List the remaining issues briefly in otherIssues.",
    "Feedback is commend, recommend, commend: give two or three real strengths around the fixes. Be direct, specific and encouraging, and speak to the speaker as you.",
    ...SHARED_RULES,
  ].join("\n\n");
}

/**
 * The largest prompt of a take, as far as it is known before transcription: the
 * coach's instructions, the talk, and its script with every section timed.
 */
export function promptBeforeTranscript(
  type: CoachInput["type"],
  talk: CoachInput["talk"],
  durationMs: number,
): string {
  const aligned = alignScript(talk.script, []);
  const span = { startMs: durationMs, endMs: durationMs };
  return [
    instructions({ type, talk, daysUntilTalk: 9_999 }),
    ...takeBlocks({
      talk,
      words: [],
      measures: { durationMs, timeLimit: "within", overByMs: durationMs },
      alignment: aligned && {
        coverage: 0.99,
        sections: aligned.sections.map((s) => ({ ...s, covered: 0.99, span })),
      },
    }),
  ].join("\n");
}

/** At most `most` items, spread evenly from the first to the last. */
function sample<T>(items: T[], most: number): T[] {
  if (items.length <= most) return items;
  return Array.from(
    { length: most },
    (_, i) => items[Math.round((i * (items.length - 1)) / (most - 1))],
  );
}

export async function coachTake(
  model: JsonModel,
  input: CoachInput,
): Promise<Coaching> {
  requireSpeech(input.words);
  const { measures, acoustics, judgment } = input;
  const { durationMs } = measures;

  /** Keeps the items anchored inside the take, with their moments clamped. */
  const anchored = <T extends { moment: Span }>(items: T[]) =>
    items.flatMap((item) => {
      const moment = clampMoment(item.moment, durationMs);
      return moment ? [{ ...item, moment }] : [];
    });

  return askWithRepair<z.output<typeof replySchema>, Coaching>(
    model,
    {
      system: instructions(input),
      user: [
        ...takeBlocks(input),
        dataBlock("measurements", {
          speakingWpm: measures.speakingWpm,
          articulationWpm: measures.articulationWpm,
          paceWindows: measures.paceWindows,
          fillersPerMinute: measures.fillersPerMinute,
          fillers: sample(measures.fillers, 50),
          pauses: sample(measures.pauses, 50),
          pitchRangeSemitones: acoustics.pitch.rangeSemitones,
          trailingOff: sample(acoustics.loudness.trailingOff, 20),
        }),
        dataBlock("judgment", judgment.dimensions),
      ].join("\n"),
      schema: replySchema,
    },
    (reply) => {
      const fixes = anchored(reply.fixes);
      const strengths = anchored(reply.strengths);
      const empty = [
        ...(fixes.length ? [] : ["fixes"]),
        ...(strengths.length ? [] : ["strengths"]),
      ];
      if (empty.length) {
        return {
          issues: `${empty.join(", ")}: no moment falls within 0 to ${durationMs} ms`,
        };
      }
      // A session's feedback is short, whatever the model sent.
      return {
        result: input.talk.drill
          ? {
              fixes: fixes.slice(0, 1),
              strengths: strengths.slice(0, 1),
              otherIssues: [],
            }
          : { fixes, strengths, otherIssues: reply.otherIssues },
      };
    },
  );
}
