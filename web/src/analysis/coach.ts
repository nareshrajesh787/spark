// What to say to the speaker: one or two fixes, and what went well.
import { z } from "zod";
import {
  askWithRepair,
  clampMoment,
  momentSchema,
  requireSpeech,
  type JudgeInput,
  type Judgment,
} from "./judge";
import { dataBlock, DATA_RULE, takeBlocks } from "./prompt";
import type { LanguageModel } from "./providers/model";
import { DIMENSIONS, LEVEL_LABELS, PRESETS } from "./rubrics";
import type { Span } from "./types";

export type CoachInput = JudgeInput & {
  judgment: Judgment;
  /** Whole days until the talk; absent or null when no date is set. */
  daysUntilTalk?: number | null;
};

export type Coaching = {
  fixes: { title: string; why: string; how: string; moment: Span }[];
  strengths: { text: string; moment: Span }[];
  otherIssues: string[];
};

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

function instructions({ type, daysUntilTalk }: CoachInput) {
  const preset = PRESETS[type];
  const weights = DIMENSIONS.map(
    (name) => `${name} ${Math.round(preset.weights[name] * 100)}%`,
  ).join(", ");
  return [
    `You are a speech coach giving feedback on one take of this kind of talk: ${preset.label}.`,
    `Levels run from 1 to 5: ${LEVEL_LABELS.join(", ")}. What matters most here: ${weights}.`,
    ...(daysUntilTalk != null && daysUntilTalk >= 0
      ? [`The talk is in ${daysUntilTalk} days.`]
      : []),
    "Rank every issue by its impact on this audience and kind of talk, times how fixable it is before the talk or the next session. Give only the top one or two as fixes: a short title, why it matters, and how to practise it. List the remaining issues briefly in otherIssues.",
    "Feedback is commend, recommend, commend: give two or three real strengths around the fixes. Be direct, specific and encouraging, and speak to the speaker as you.",
    "Base statements about delivery on the measurements. Do not invent numbers or quotes. Give no overall score.",
    "Every fix and strength needs the moment that shows it: startMs and endMs in milliseconds within the take.",
    DATA_RULE,
  ].join("\n\n");
}

export async function coachTake(
  model: LanguageModel,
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
          fillers: measures.fillers.slice(0, 50),
          pauses: measures.pauses.slice(0, 50),
          pitchRangeSemitones: acoustics.pitch.rangeSemitones,
          trailingOff: acoustics.loudness.trailingOff.slice(0, 20),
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
      return {
        result: { fixes, strengths, otherIssues: reply.otherIssues },
      };
    },
  );
}
