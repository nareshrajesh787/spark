// The report on the public sample page: a made-up talk and speaker. The words,
// levels and notes are written by hand; the figures are worked out from the
// words by the same code as a real take's.
import { alignScript } from "@/analysis/alignment";
import { measure } from "@/analysis/measures";
import type { Span, Word } from "@/analysis/types";
import type { AnalysisData } from "@/app/talks/[id]/analysis/types";

const script = [
  "Every spring our town plants two hundred street trees. By the end of August, about one in three of them is dead.",
  "The reason is simple. A young tree has small roots, and we stop watering it after its first summer.",
  "Watering for a second summer costs less than planting the same tree again. The crews and the trucks are already on those streets.",
  "So I am asking the council for one thing. Fund a second summer of watering, starting this June.",
].join("\n\n");

/**
 * What was said, a stretch at a time: the milliseconds each word takes, the
 * words, and how long the speaker then stops.
 */
const SPOKEN: [msPerWord: number, text: string, thenMs: number][] = [
  [350, "So, um, every spring our town plants two hundred street trees.", 500],
  [360, "By the end of August,", 200],
  [360, "about one in three of them is dead.", 900],
  [340, "The reason is, um,", 200],
  [340, "simple.", 1000],
  [330, "A young tree has small roots,", 400],
  [330, "and we stop watering it after its first summer.", 200],
  [
    260,
    "Now I know budgets are tight and everyone here has, you know, a long list of things that matter to them,",
    600,
  ],
  [
    250,
    "and I have a long list too, and I could talk about shade and heat and drains and house prices all evening,",
    150,
  ],
  [260, "but I will try to stick to the trees.", 150],
  [390, "So I am asking the council for one thing.", 500],
  [410, "Fund a second summer of watering, starting this June.", 700],
  [330, "And, um, yeah, I think that is basically it.", 800],
];

const words: Word[] = [];
let at = 800;
for (const [msPerWord, text, thenMs] of SPOKEN) {
  for (const word of text.split(" ")) {
    words.push({
      text: word,
      startMs: at,
      endMs: at + msPerWord - 60,
      confidence: 0.95,
    });
    at += msPerWord;
  }
  at += thenMs;
}
const durationMs = at + 800;

/** From the first word of one phrase to the last word of another. */
function moment(from: string, to = from): Span {
  const said = words.map((word) => word.text).join(" ");
  const wordsBefore = (index: number) =>
    said.slice(0, index).split(" ").length - 1;
  const first = said.indexOf(from);
  const last = said.indexOf(to, first);
  if (first < 0 || last < 0) throw new Error(`Not said: ${from}`);
  return {
    startMs: words[wordsBefore(first)]!.startMs,
    endMs: words[wordsBefore(last + to.length)]!.endMs,
  };
}

const talk: AnalysisData["talk"] = {
  type: "presentation",
  title: "Give street trees a second summer",
  description: "A short case to the town council.",
  audience: "Town councillors",
  script,
  goals: ["Slow down"],
  timeLimitMinSec: null,
  timeLimitMaxSec: 45,
  talkDate: null,
};

export const sample: AnalysisData = {
  takeId: "sample",
  status: "done",
  errorCode: null,
  retryAfter: null,
  canRetry: false,
  fixRatings: {},
  practise: null,
  talk,
  transcript: { language: "en", words },
  acoustics: null,
  measures: measure(words, {
    durationMs,
    limitMinSec: talk.timeLimitMinSec,
    limitMaxSec: talk.timeLimitMaxSec,
  }),
  alignment: alignScript(script, words),
  judgment: {
    rubricVersion: "sample",
    dimensions: [
      {
        name: "Content",
        level: 3,
        evidence:
          "The loss of one tree in three is concrete. The cost of watering is never said, so the council cannot weigh it.",
        moments: [moment("By the end", "is dead.")],
      },
      {
        name: "Organization",
        level: 3,
        evidence:
          "Problem, cause and ask arrive in order. A long aside comes between the cause and the ask.",
        moments: [moment("Now I know", "the trees.")],
      },
      {
        name: "Delivery",
        level: 2,
        evidence:
          "The opening and the ask are steady. The middle speeds up until the points run together.",
        moments: [moment("Now I know", "all evening,")],
      },
    ],
  },
  coaching: {
    fixes: [
      {
        title: "Swap the aside for the cost",
        why: "Your script compares watering with replanting, and you never said it. That is the reason to say yes.",
        how: "Cut from “Now I know” to “the trees”. Say: watering for a second summer costs less than planting the same tree again.",
        moment: moment("Now I know", "the trees."),
      },
      {
        title: "Stop after the ask",
        why: "Your ask was clear, then “I think that is basically it” took the weight off it.",
        how: "Say “starting this June”, look up, and wait two seconds.",
        moment: moment("And, um,", "basically it."),
      },
    ],
    strengths: [
      {
        text: "You let “one in three of them is dead” sit before moving on.",
        moment: moment("about one in three", "is dead."),
      },
      {
        text: "You asked for one thing, and named the month.",
        moment: moment("Fund a second", "this June."),
      },
    ],
    otherIssues: ["The opening “So, um” delays a strong first line."],
  },
  rubricVersion: "sample",
  speechModel: "sample",
  languageModel: "sample",
  updatedAt: "2026-12-22T00:00:00.000Z",
  previous: null,
};
