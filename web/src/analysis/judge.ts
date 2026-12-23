// Levels for a take: the model judges what was said and how it was ordered;
// delivery is worked out here from what was measured.
import { z } from "zod";
import type { TalkType } from "../talks/schema";
import { clockSeconds } from "../talks/time";
import type { DimensionJudgment, Judgment } from "./judgments";
import {
  DATA_RULE,
  OPENING_RULE,
  PRACTICE_RULE,
  sessionRules,
  takeBlocks,
} from "./prompt";
import { InvalidOutputError } from "./providers/errors";
import type { JsonModel } from "./providers/model";
import {
  ANSWER_RUBRIC,
  OPENING_RUBRIC,
  PRESETS,
  RUBRIC_VERSION,
  type Level,
} from "./rubrics";
import type { Acoustics, Alignment, Measures, Span, Word } from "./types";

export type JudgeInput = {
  type: TalkType;
  /** For a custom talk, `description` holds the speaker's rubric notes. */
  talk: {
    title: string;
    description: string;
    audience: string;
    script: string;
    goals: string[];
    /** A practice answer to an audience question, not a run of the talk. */
    practice?: boolean;
    /** An attempt at the talk's first seconds, likewise. */
    opening?: boolean;
    /** A practice session; there is then no talk. */
    drill?: {
      prompt: string;
      goal: string;
      content: boolean;
      timeLimitSec?: number;
    };
  };
  words: Word[];
  measures: Measures;
  acoustics: Acoustics;
  alignment: Alignment | null;
};

export type { DimensionJudgment, Judgment };

export const MIN_WORDS = 20;

/** Too little was said to judge; no model is called. */
export class NotEnoughSpeechError extends Error {
  override name = "NotEnoughSpeechError";
  readonly code = "not-enough-speech";

  constructor() {
    super("Not enough speech to judge");
  }
}

export function requireSpeech(words: Word[]) {
  if (words.length < MIN_WORDS) throw new NotEnoughSpeechError();
}

/** The part of a moment inside the take, or null if none of it is. */
export function clampMoment(
  { startMs, endMs }: Span,
  durationMs: number,
): Span | null {
  const start = Math.max(0, Math.round(startMs));
  const end = Math.min(durationMs, Math.round(endMs));
  return end > start ? { startMs: start, endMs: end } : null;
}

export const momentSchema = z.object({
  startMs: z.number(),
  endMs: z.number(),
});

/**
 * Asks, and asks once more if the reply can't be used. `finish` turns a reply
 * that fits the schema into the result, or says what is still wrong with it.
 */
export async function askWithRepair<T, R>(
  model: JsonModel,
  request: { system: string; user: string; schema: z.ZodType<T> },
  finish: (value: T) => { result: R } | { issues: string },
): Promise<R> {
  const attempt = async (user: string) => {
    const reply = await model.generate({ ...request, user });
    const finished = finish(reply.value);
    if ("result" in finished) return finished.result;
    const { inputTokens, outputTokens } = reply;
    throw new InvalidOutputError(finished.issues, {
      inputTokens,
      outputTokens,
      model: reply.model,
    });
  };
  try {
    return await attempt(request.user);
  } catch (error) {
    if (!(error instanceof InvalidOutputError)) throw error;
    return attempt(
      `${request.user}\n\nYour previous reply was rejected: ${error.issues}. Reply again, complete and in the required format.`,
    );
  }
}

// Delivery

export type Finding = {
  /** The part of delivery it counts against; `time` is the talk's limit. */
  skill: "pace" | "pausing" | "fillers" | "pitch" | "energy" | "time";
  penalty: number;
  note: string;
  moments: Span[];
};

const PAUSE_STALL_MS = 1_000;
/** An overrun this small is the time it takes to stop the recording. */
const IGNORED_OVERRUN_MS = 2_000;
const CLUSTER_MS = 10_000;

/** The stretch with the most fillers close together. */
function fillerCluster(fillers: Span[]): Span[] {
  let best: Span[] = [];
  for (const first of fillers) {
    const near = fillers.filter(
      (f) =>
        f.startMs >= first.startMs && f.startMs - first.startMs < CLUSTER_MS,
    );
    if (near.length > best.length) best = near;
  }
  return best.length
    ? [{ startMs: best[0].startMs, endMs: best[best.length - 1].endMs }]
    : [];
}

const span = ({ startMs, endMs }: Span): Span => ({ startMs, endMs });

/** What measured delivery falls short in, against the norms of the talk type. */
export function deliveryFindings(
  type: TalkType,
  measures: Measures,
  { pitch, loudness }: Acoustics,
): Finding[] {
  const { norms } = PRESETS[type];
  // At least one, so that a short take's rates aren't exaggerated.
  const minutes = Math.max(1, measures.durationMs / 60_000);
  const found: Finding[] = [];

  const [slowest, fastest] = norms.paceWpm;
  const wpm = measures.speakingWpm;
  if (wpm < slowest || wpm > fastest) {
    const fast = wpm > fastest;
    const windows = [...measures.paceWindows].sort((a, b) =>
      fast ? b.wpm - a.wpm : a.wpm - b.wpm,
    );
    found.push({
      skill: "pace",
      penalty: wpm < slowest * 0.8 || wpm > fastest * 1.2 ? 2 : 1,
      note: `That is ${fast ? "faster" : "slower"} than the usual ${slowest} to ${fastest}.`,
      moments: windows.slice(0, 1).map(span),
    });
  }

  const rate = measures.fillers.length / minutes;
  if (rate > norms.fillersPerMinute.ok) {
    found.push({
      skill: "fillers",
      penalty: rate > norms.fillersPerMinute.high ? 2 : 1,
      note: `Fillers came ${rate.toFixed(1)} times a minute.`,
      moments: fillerCluster(measures.fillers),
    });
  }

  // A median of zero means no pitch could be read.
  if (pitch.medianHz > 0 && pitch.rangeSemitones < norms.pitchRangeSemitones) {
    found.push({
      skill: "pitch",
      penalty: pitch.rangeSemitones < norms.pitchRangeSemitones * 0.65 ? 2 : 1,
      note: `Your pitch moved only ${pitch.rangeSemitones.toFixed(1)} semitones, which can sound flat.`,
      moments: [],
    });
  }

  const faded = loudness.trailingOff;
  if (faded.length / minutes > 1) {
    found.push({
      skill: "energy",
      penalty: faded.length / minutes > 3 ? 2 : 1,
      note: `Your voice trailed off at the end of ${faded.length} phrases.`,
      moments: faded.slice(0, 2).map(span),
    });
  }

  const stalls = measures.pauses.filter(
    (p) =>
      p.placement === "mid-phrase" && p.endMs - p.startMs >= PAUSE_STALL_MS,
  );
  if (stalls.length / minutes > 2) {
    found.push({
      skill: "pausing",
      penalty: stalls.length / minutes > 4 ? 2 : 1,
      note: `You stopped mid-phrase for a second or more ${stalls.length} times.`,
      moments: stalls.slice(0, 2).map(span),
    });
  }

  const breaks = measures.pauses.filter(
    (p) => p.placement === "between-sentences",
  ).length;
  if (measures.durationMs >= 60_000 && breaks / minutes < 2) {
    found.push({
      skill: "pausing",
      penalty: 1,
      note: "You rarely paused between sentences.",
      moments: [],
    });
  }

  if (measures.timeLimit === "over" && measures.overByMs > IGNORED_OVERRUN_MS) {
    const { overByMs, durationMs } = measures;
    found.push({
      skill: "time",
      penalty: overByMs > norms.seriouslyOverMs ? 2 : 1,
      note: `You ran ${clockSeconds(Math.ceil(overByMs / 1000))} over the time limit.`,
      moments:
        overByMs < durationMs
          ? [{ startMs: durationMs - overByMs, endMs: durationMs }]
          : [],
    });
  } else if (measures.timeLimit === "under") {
    found.push({
      skill: "time",
      penalty: 1,
      note: "You finished under the minimum time.",
      moments: [],
    });
  }

  return found.sort((a, b) => b.penalty - a.penalty);
}

/** The level for a total of penalties: 0, 1, 2-3, 4-5, 6 or more. */
const levelFor = (penalty: number): Level =>
  penalty === 0
    ? 5
    : penalty === 1
      ? 4
      : penalty <= 3
        ? 3
        : penalty <= 5
          ? 2
          : 1;

export function judgeDelivery(
  type: TalkType,
  measures: Measures,
  acoustics: Acoustics,
): DimensionJudgment {
  const found = deliveryFindings(type, measures, acoustics);
  const inside = (moments: Span[]) =>
    moments
      .map((m) => clampMoment(m, measures.durationMs))
      .filter((m) => m !== null);

  let moments = inside(found.flatMap((f) => f.moments)).slice(0, 5);
  if (moments.length === 0) {
    // Something to listen to: the stretch closest to the take's overall pace.
    const typical = [...measures.paceWindows].sort(
      (a, b) =>
        Math.abs(a.wpm - measures.speakingWpm) -
        Math.abs(b.wpm - measures.speakingWpm),
    );
    moments = inside([
      typical[0]
        ? span(typical[0])
        : { startMs: 0, endMs: measures.durationMs },
    ]);
  }

  return {
    name: "Delivery",
    level: levelFor(found.reduce((sum, f) => sum + f.penalty, 0)),
    evidence: [
      `You spoke at ${Math.round(measures.speakingWpm)} words per minute.`,
      ...(found.length
        ? found.map((f) => f.note)
        : [
            "Nothing measured fell outside the usual range for this kind of talk.",
          ]),
    ].join(" "),
    moments,
  };
}

// Content and organization

const judgedSchema = z.object({
  level: z.int().min(1).max(5),
  evidence: z.string().trim().min(1).max(1_500),
  moments: z.array(momentSchema).min(1).max(5),
});

const replySchema = z.object({
  content: judgedSchema,
  organization: judgedSchema,
});

function instructions(
  type: TalkType,
  { practice, opening, drill }: JudgeInput["talk"],
) {
  const preset = PRESETS[type];
  const { focus, descriptors } = practice
    ? ANSWER_RUBRIC
    : opening
      ? OPENING_RUBRIC
      : preset;
  const rubric = (["Content", "Organization"] as const).map(
    (name) =>
      `${name}. Look for: ${focus[name]}\n${descriptors[name]
        .map((text, i) => `${i + 1} - ${text}`)
        .join("\n")}`,
  );
  return [
    drill
      ? "You are an experienced speech judge assessing one short spoken practice session."
      : practice
        ? `You are an experienced speech judge assessing one spoken answer from a speaker preparing this kind of talk: ${preset.label}.`
        : opening
          ? `You are an experienced speech judge assessing the opening of this kind of talk: ${preset.label}.`
          : `You are an experienced speech judge assessing one take of this kind of talk: ${preset.label}.`,
    ...(practice ? [PRACTICE_RULE] : []),
    ...(opening ? [OPENING_RULE] : []),
    ...(drill ? sessionRules(drill) : []),
    "Judge only Content and Organization. Delivery is measured separately.",
    ...rubric,
    drill
      ? "Judge it as a response to what was asked, weighing the session's goal."
      : practice
        ? "Judge it as an answer to this audience, where one is given."
        : opening
          ? "Judge it as an opening for this audience, where one is given."
          : "Judge against the audience, goals and script where given. Paraphrasing a script is fine.",
    ...(type === "custom" && !practice && !opening && !drill
      ? [
          "The talk's description may say what matters to the speaker; weigh that as part of what to look for.",
        ]
      : []),
    "For each dimension give a level, evidence of one to three sentences addressed to the speaker, and one to three moments that show it. A moment is startMs and endMs in milliseconds, taken from the transcript line times.",
    DATA_RULE,
  ].join("\n\n");
}

export async function judgeTake(
  model: JsonModel,
  input: JudgeInput,
): Promise<Judgment> {
  requireSpeech(input.words);
  const { durationMs } = input.measures;
  const delivery = judgeDelivery(input.type, input.measures, input.acoustics);
  // A drill of delivery alone: what was measured is the whole judgment.
  if (input.talk.drill && !input.talk.drill.content) {
    return { rubricVersion: RUBRIC_VERSION, dimensions: [delivery] };
  }

  return askWithRepair<z.output<typeof replySchema>, Judgment>(
    model,
    {
      system: instructions(input.type, input.talk),
      user: takeBlocks(input).join("\n"),
      schema: replySchema,
    },
    (reply) => {
      const dimensions = (
        [
          ["Content", reply.content],
          ["Organization", reply.organization],
        ] as const
      ).map(([name, judged]) => ({
        name,
        level: judged.level as Level,
        evidence: judged.evidence,
        moments: judged.moments
          .map((m) => clampMoment(m, durationMs))
          .filter((m) => m !== null),
      }));
      const unanchored = dimensions.filter((d) => d.moments.length === 0);
      if (unanchored.length) {
        return {
          issues: `${unanchored.map((d) => `${d.name.toLowerCase()}.moments`).join(", ")}: no moment falls within 0 to ${durationMs} ms`,
        };
      }
      return {
        result: {
          rubricVersion: RUBRIC_VERSION,
          dimensions: [...dimensions, delivery],
        },
      };
    },
  );
}
