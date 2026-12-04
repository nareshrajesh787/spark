// What good looks like for each talk type (spec 4.6, 4.7). Competition wording
// follows the categories of NSDA and NCFCA ballots. The norms are starting
// points for the evaluation harness to tune.
import { defaultHasQa, type TalkType } from "../talks/schema";

/** Stored with each result. Change it whenever a rubric, norm or prompt does. */
export const RUBRIC_VERSION = "2026-12-03.1";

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

const SCALE: Record<Dimension, Descriptors> = {
  Content: [
    "The point is unclear or missing, with little to support it.",
    "A point can be found, but support is thin, generic or off the subject.",
    "A clear point with relevant support that is uneven in places.",
    "A clear point, specific and convincing support, fitted to the audience.",
    "A memorable point where every piece of support earns its place for this audience.",
  ],
  Organization: [
    "No discernible opening, order or ending.",
    "Some order, but the listener often loses the thread.",
    "Opening, body and ending are there; some transitions or priorities are weak.",
    "Easy to follow, with a purposeful opening, signposted body and clear ending.",
    "The structure itself strengthens the message, from first line to last.",
  ],
  Delivery: [
    "Delivery makes the talk hard to follow.",
    "Several habits of pace, fillers, pauses or voice distract from the message.",
    "Mostly comfortable to listen to, with a few noticeable habits.",
    "Controlled and varied, with only minor lapses.",
    "Pace, pauses and voice consistently serve the meaning.",
  ],
};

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
  norms: Partial<Norms> = {},
): Preset => ({
  label,
  qaDefault: defaultHasQa(type),
  weights: { Content: content, Organization: organization, Delivery: delivery },
  descriptors: SCALE,
  focus,
  norms: { ...NORMS, ...norms },
});

export const PRESETS: Record<TalkType, Preset> = {
  presentation: preset("presentation", "Presentation", [0.35, 0.35, 0.3], {
    Content:
      "Takeaways the audience can act on or repeat; claims explained and supported.",
    Organization:
      "A stated purpose, signposted sections and a summary of the takeaways.",
  }),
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
      paceWpm: [130, 180],
      fillersPerMinute: { ok: 2, high: 5 },
      seriouslyOverMs: 0,
    },
  ),
  interview: preset("interview", "Interview answers", [0.45, 0.3, 0.25], {
    Content:
      "Answers the question asked, with a specific example, the speaker's own actions and a result.",
    Organization:
      "Concise, with situation, task, action and result (STAR) in order.",
  }),
  toast: preset(
    "toast",
    "Toast / ceremony",
    [0.35, 0.2, 0.45],
    {
      Content: "Warmth and a particular story about the people or occasion.",
      Organization:
        "A short arc with good timing that lands on a clear toast or closing line.",
    },
    { paceWpm: [110, 160], fillersPerMinute: { ok: 4, high: 8 } },
  ),
  custom: preset("custom", "Custom", [0.35, 0.3, 0.35], {
    Content:
      "A clear point, relevant support and fit for the stated audience and goals.",
    Organization:
      "A purposeful opening, an order the listener can follow and a clear ending.",
  }),
};
