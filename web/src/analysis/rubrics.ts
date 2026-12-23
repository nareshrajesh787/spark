// What good looks like for each talk type (spec 4.6, 4.7). Competition wording
// follows the categories of NSDA and NCFCA ballots. The norms are starting
// points for the evaluation harness to tune.
import { defaultHasQa, type TalkType } from "../talks/schema";

/** Stored with each result. Change it whenever a rubric, norm or prompt does. */
export const RUBRIC_VERSION = "2026-12-23.1";

export const LEVEL_LABELS = [
  "Getting started",
  "Developing",
  "Solid",
  "Strong",
  "Polished",
] as const;

export type Level = 1 | 2 | 3 | 4 | 5;

export const DIMENSIONS = ["Content", "Organization", "Delivery"] as const;

export type Dimension = (typeof DIMENSIONS)[number];

type Descriptors = readonly [string, string, string, string, string];

export type Norms = {
  /** Comfortable speaking rate, in words per minute. */
  paceWpm: readonly [number, number];
  /** Fillers per minute: more than `ok` is noticeable, more than `high` distracting. */
  fillersPerMinute: { ok: number; high: number };
  /** The smallest pitch range that doesn't sound flat. */
  pitchRangeSemitones: number;
  /** Time past the limit that counts as seriously over. */
  seriouslyOverMs: number;
};

const NORMS: Norms = {
  paceWpm: [120, 170],
  fillersPerMinute: { ok: 3, high: 6 },
  pitchRangeSemitones: 4,
  seriouslyOverMs: 30_000,
};

export type Preset = {
  label: string;
  qaDefault: boolean;
  /** Relative importance, for choosing what to fix first. */
  weights: Record<Dimension, number>;
  descriptors: Record<Dimension, Descriptors>;
  focus: { Content: string; Organization: string };
  norms: Norms;
};

const preset = (
  type: TalkType,
  label: string,
  [content, organization, delivery]: [number, number, number],
  focus: Preset["focus"],
  descriptors: Preset["descriptors"],
  norms: Partial<Norms> = {},
): Preset => ({
  label,
  qaDefault: defaultHasQa(type),
  weights: { Content: content, Organization: organization, Delivery: delivery },
  descriptors,
  focus,
  norms: { ...NORMS, ...norms },
});

/**
 * Content and organization of a practice answer to an audience question, in
 * place of the talk's own, whatever its type.
 */
export const ANSWER_RUBRIC: {
  focus: Preset["focus"];
  descriptors: Record<keyof Preset["focus"], Descriptors>;
} = {
  focus: {
    Content:
      "A direct point, support that would satisfy this audience and nothing off the subject.",
    Organization:
      "Leads with the answer, supports it briefly and stops on a clear line.",
  },
  descriptors: {
    Content: [
      "No answer can be found.",
      "An answer is hinted at, with little to support it.",
      "A clear answer with support that is thin or generic in places.",
      "A direct answer with specific, relevant support.",
      "A direct, convincing answer with the one piece of support that settles it.",
    ],
    Organization: [
      "Rambles with no point to hold on to.",
      "The point arrives late or gets lost in detail.",
      "The point can be followed, with detours or a trailing end.",
      "Answer first, brief support and a clean finish.",
      "Tight from the first word: answer, proof and a line that closes it.",
    ],
  },
};

/** Content and organization of an attempt at a talk's first seconds. */
export const OPENING_RUBRIC: typeof ANSWER_RUBRIC = {
  focus: {
    Content:
      "A hook that makes this audience want the rest, and a clear sense of what the talk is about.",
    Organization:
      "A deliberate first line, then a short step to the subject or purpose.",
  },
  descriptors: {
    Content: [
      "No sense of the subject, and no reason to listen.",
      "The subject is named, with nothing to draw the listener in.",
      "The subject is clear; the hook is familiar or slow to land.",
      "A hook that fits this audience and leads plainly into the subject.",
      "A first line this audience could not ignore, with the point of the talk already in view.",
    ],
    Organization: [
      "Starts nowhere in particular and wanders.",
      "Warm-up words delay the real start.",
      "A recognisable start, with a loose step to the subject.",
      "Starts on purpose and moves cleanly to the subject.",
      "Every sentence earns its place, from the first word to the way into the talk.",
    ],
  },
};

export const PRESETS: Record<TalkType, Preset> = {
  presentation: preset(
    "presentation",
    "Presentation",
    [0.35, 0.35, 0.3],
    {
      Content:
        "Takeaways the audience can act on or repeat; claims explained and supported.",
      Organization:
        "A stated purpose, signposted sections and a summary of the takeaways.",
    },
    {
      Content: [
        "No takeaway can be found; the audience would not know what to do with this.",
        "A topic is covered, but takeaways are vague and claims go unexplained.",
        "A usable takeaway with relevant support that is thin or generic in places.",
        "Clear takeaways, explained and supported with examples this audience will recognise.",
        "Takeaways the audience could repeat tomorrow, each backed by precise, well-chosen support.",
      ],
      Organization: [
        "No stated purpose; points arrive in no order.",
        "A rough order, but the purpose and section changes are easy to miss.",
        "Purpose, body and close are present; signposting or the summary is weak.",
        "Purpose stated early, sections signposted and takeaways summarised.",
        "The structure makes the argument for you, and the close ties every section to the purpose.",
      ],
      Delivery: [
        "Hard to listen to for the length of a presentation.",
        "Habits of pace, fillers, pauses or voice often pull attention from the material.",
        "Comfortable to follow, with some habits a room would notice.",
        "Steady and varied enough to hold a room, with minor lapses.",
        "Pace, pauses and voice guide the audience to what matters.",
      ],
    },
  ),
  pitch: preset(
    "pitch",
    "Pitch",
    [0.4, 0.3, 0.3],
    {
      Content:
        "A concrete problem, a credible solution, evidence, persuasion and an explicit ask.",
      Organization:
        "A hook, then problem, solution and proof, ending on the ask.",
    },
    {
      Content: [
        "No clear problem, solution or ask.",
        "The idea is described, but the problem, evidence or ask is missing or unconvincing.",
        "Problem, solution and ask are there; evidence or persuasion is uneven.",
        "A concrete problem, credible solution, real evidence and an explicit ask.",
        "A case that is hard to turn down: vivid problem, proven solution and a precise ask.",
      ],
      Organization: [
        "No hook and no route from problem to ask.",
        "Parts of a pitch appear out of order; the ask gets lost.",
        "Problem, solution and proof follow, but the hook or the ending is flat.",
        "A working hook, a logical build and an ending on the ask.",
        "Each beat creates the need for the next, from hook to ask.",
      ],
      Delivery: [
        "Delivery undermines confidence in the idea.",
        "Hesitation, rushing or a flat voice often weakens the case.",
        "Mostly confident, with habits that soften key claims.",
        "Confident and energetic, with only small slips.",
        "Conviction in every line, with the ask landing cleanly.",
      ],
    },

    { paceWpm: [130, 180] },
  ),
  competition: preset(
    "competition",
    "Competition speech",
    [0.35, 0.3, 0.35],
    {
      Content:
        "As on a ballot: a clear thesis, analysis in depth, credible sources and relevance to the question or topic.",
      Organization:
        "As on a ballot: attention-getting introduction, previewed and balanced main points, transitions and a conclusion that returns to the opening.",
    },
    {
      Content: [
        "No thesis; little analysis or evidence.",
        "A weak thesis with shallow analysis and unsupported claims.",
        "A clear thesis with adequate analysis and some credible sources.",
        "A strong thesis, developed analysis and credible sources tied to the question or topic.",
        "Original, deep analysis with authoritative sources, all serving a sharp thesis.",
      ],
      Organization: [
        "No recognisable introduction, main points or conclusion.",
        "Main points are hard to separate; introduction or conclusion is missing.",
        "Introduction, main points and conclusion, with thin preview or transitions.",
        "Engaging introduction, previewed and balanced points, clear transitions and a full conclusion.",
        "Ballot-leading structure: every transition advances the thesis and the conclusion returns to the opening.",
      ],
      Delivery: [
        "Well below competitive standard in rate, fluency or vocal variety.",
        "Frequent breaks in fluency, rate or variety that a ballot would mark down.",
        "Competent, with noticeable lapses in fluency, rate or variety.",
        "Polished fluency and purposeful variety, with minor faults.",
        "Final-round delivery: fluent, precise and expressive throughout.",
      ],
    },

    {
      paceWpm: [130, 180],
      fillersPerMinute: { ok: 2, high: 5 },
    },
  ),
  interview: preset(
    "interview",
    "Interview answers",
    [0.45, 0.3, 0.25],
    {
      Content:
        "Answers the question asked, with a specific example, the speaker's own actions and a result.",
      Organization:
        "Concise, with situation, task, action and result (STAR) in order.",
    },
    {
      Content: [
        "Does not answer the question asked.",
        "Answers loosely, with general claims and no real example.",
        "Answers with an example; the speaker's own actions or the result are unclear.",
        "A direct answer with a specific example, clear personal actions and a result.",
        "A compelling answer whose example, actions and measured result show exactly the quality asked about.",
      ],
      Organization: [
        "Rambles with no beginning or end.",
        "Details come out of order and the answer runs on.",
        "Situation, action and result can be found, with detours.",
        "Concise and in order: situation, task, action, result.",
        "Tight STAR answer that opens on the point and ends on the result.",
      ],
      Delivery: [
        "Hard to follow; sounds unready.",
        "Hesitation, fillers or rushing often make the speaker sound unsure.",
        "Mostly composed, with some habits that suggest nerves.",
        "Composed and clear, with minor lapses.",
        "Calm, confident and conversational from first word to last.",
      ],
    },
  ),
  toast: preset(
    "toast",
    "Toast / ceremony",
    [0.35, 0.2, 0.45],
    {
      Content: "Warmth and a particular story about the people or occasion.",
      Organization:
        "A short arc with good timing that lands on a clear toast or closing line.",
    },
    {
      Content: [
        "No sense of who or what is being celebrated.",
        "Generic praise with no particular story.",
        "A relevant story, told with some warmth.",
        "A particular, warm story that clearly honours the people or occasion.",
        "A story only this speaker could tell, moving the room towards the people honoured.",
      ],
      Organization: [
        "No arc and no ending.",
        "Wanders; the toast or closing line is unclear.",
        "Opening, story and close, with slack timing.",
        "A short arc with good timing and a clear closing toast.",
        "Perfectly paced: setup, turn and a closing line that lands.",
      ],
      Delivery: [
        "The warmth cannot be heard.",
        "Rushing, fillers or a flat voice often spoil the moment.",
        "Pleasant to hear, with some habits that blunt the timing.",
        "Warm and well timed, with minor slips.",
        "Voice and pauses give every beat its feeling.",
      ],
    },

    { paceWpm: [110, 160], fillersPerMinute: { ok: 4, high: 8 } },
  ),
  custom: preset(
    "custom",
    "Custom",
    [0.35, 0.3, 0.35],
    {
      Content:
        "A clear point, relevant support and fit for the stated audience and goals.",
      Organization:
        "A purposeful opening, an order the listener can follow and a clear ending.",
    },
    {
      Content: [
        "The point is unclear or missing, with little to support it.",
        "A point can be found, but support is thin, generic or off the speaker's goals.",
        "A clear point with relevant support that is uneven in places.",
        "A clear point and convincing support, fitted to the stated audience and goals.",
        "A memorable point where all support serves the audience, goals and notes given.",
      ],
      Organization: [
        "No discernible opening, order or ending.",
        "Some order, but the listener often loses the thread.",
        "Opening, body and ending are there; some transitions or priorities are weak.",
        "Easy to follow, with a purposeful opening, clear body and firm ending.",
        "The structure itself strengthens the message, from first line to last.",
      ],
      Delivery: [
        "Delivery makes the talk hard to follow.",
        "Several habits of pace, fillers, pauses or voice distract from the message.",
        "Mostly comfortable to listen to, with a few noticeable habits.",
        "Controlled and varied, with only minor lapses.",
        "Pace, pauses and voice consistently serve the meaning.",
      ],
    },
  ),
};
