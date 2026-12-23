// Stands in for `src/analysis/deps.ts` in the end-to-end harness: the real
// database and pipeline, with providers that call nobody and make up a take
// about a minute long. Used only with `HARNESS_ANALYSIS=true`. A talk with
// "silent" in its title has takes with nothing in them, and one with
// "stumbles" is refused by the judge the first time.
import "../guard";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { takes, talks } from "@/db/schema";
import { signedReadUrl } from "@/takes/storage";
import type { Deps } from "@/analysis/pipeline";
import { ProviderError } from "@/analysis/providers/errors";
import { fakeTranscriber } from "@/analysis/providers/fake";
import type { LanguageModel } from "@/analysis/providers/model";
import type { Acoustics, Word } from "@/analysis/types";

const DURATION_MS = 66_000;

const SAID = [
  "Good morning, um, thanks for making the time today.",
  "Every week our support team answers the same forty questions, like, over and over.",
  "That is nine hours that nobody gets back.",
  "We built a small assistant that drafts those answers from our own help pages.",
  "In the pilot it, uh, handled six in ten of them without any edits at all.",
  "Customers waited minutes instead of a day.",
  "So, um, the team spent the saved time on the problems that actually need a person.",
  "There are risks, you know, and the biggest is a confident wrong answer.",
  "That is why every draft is checked by a person before it is sent.",
  "I am asking for one quarter and two engineers to take it to every queue.",
  "If it does not save five hours a week by March, we stop.",
  "Thank you, and I am, um, happy to take questions.",
];

/** Each sentence from its own mark, one of them with a stall in the middle. */
function words(): Word[] {
  return SAID.flatMap((sentence, line) => {
    let at = 600 + line * 5_400;
    // The fourth sentence is rushed; the last three run quicker too.
    const each = line === 3 || line > 8 ? 270 : 340;
    return sentence.split(" ").map((text, i) => {
      if (line === 4 && i === 7) at += 1_100;
      const word = {
        text,
        startMs: at,
        endMs: at + each - 60,
        confidence: 0.9,
      };
      at += each;
      return word;
    });
  });
}

const acoustics: Acoustics = {
  durationMs: DURATION_MS,
  pitch: { medianHz: 172, rangeSemitones: 5.2, windows: [] },
  loudness: { meanDb: -22, rangeDb: 11, windows: [], trailingOff: [] },
};

const SILENT = "#silent";
/** An attempt at an opening is held to a minute. */
const OPENING = "#opening";

const silence: Acoustics = {
  durationMs: DURATION_MS,
  pitch: { medianHz: 0, rangeSemitones: 0, windows: [] },
  loudness: { meanDb: -100, rangeDb: 0, windows: [], trailingOff: [] },
};

/** The address of a take's audio, marked if its talk asks for silence. */
async function signUrl(pathname: string) {
  const url = await signedReadUrl(pathname);
  const [talk] = await getDb()
    .select({ title: talks.title, kind: takes.kind })
    .from(takes)
    .innerJoin(talks, eq(talks.id, takes.talkId))
    .where(eq(takes.blobPathname, pathname));
  if (talk?.title.includes("silent")) return `${url}${SILENT}`;
  return talk?.kind === "opening" ? `${url}${OPENING}` : url;
}

const wait = () =>
  new Promise((done) =>
    setTimeout(done, Number(process.env.HARNESS_DELAY_MS ?? 4_000)),
  );

const REPLIES = [
  {
    content: {
      level: 4,
      evidence:
        "You made the cost concrete with the forty repeated questions and backed the fix with pilot numbers your team can picture.",
      moments: [{ startMs: 6_000, endMs: 15_000 }],
    },
    organization: {
      level: 3,
      evidence:
        "Problem, proof and ask arrive in a sensible order, but the move from results to risks happens without a signpost.",
      moments: [{ startMs: 38_400, endMs: 43_000 }],
    },
  },
  {
    fixes: [
      {
        title: "Put your ask in the first thirty seconds",
        why: "A leadership team listens differently once they know what you want from them. Yours arrives at 0:49, after most of the deciding has happened.",
        how: "After the nine hours line, say: “I’m asking for one quarter and two engineers.” Then prove it, and repeat it at the end.",
        moment: { startMs: 49_200, endMs: 54_000 },
      },
      {
        title: "Let the pilot result land",
        why: "Six in ten is your strongest number, and a stall in the middle of it makes it sound unsure.",
        how: "Say the sentence in one breath, then stop for a full second before the next.",
        moment: { startMs: 22_200, endMs: 27_200 },
      },
    ],
    strengths: [
      {
        text: "“Nine hours that nobody gets back” is a line your audience will repeat after you leave.",
        moment: { startMs: 11_400, endMs: 14_200 },
      },
      {
        text: "You named the biggest risk yourself and answered it straight away.",
        moment: { startMs: 38_400, endMs: 48_000 },
      },
      {
        text: "The stop rule at the end makes the ask feel safe to say yes to.",
        moment: { startMs: 54_600, endMs: 58_500 },
      },
    ],
    otherIssues: [
      "“Um” opens several sentences; a silent beat does the same job.",
      "The thank-you could be shorter.",
    ],
  },
  {
    questions: [
      ["friendly", "What did the pilot team like most about it?"],
      ["friendly", "Which queue would you take it to first?"],
      ["pointed", "What happens to the four in ten it can’t answer?"],
      ["pointed", "How did you measure the nine hours?"],
      ["hard", "Who answers for a confident wrong reply that gets through?"],
    ].map(([difficulty, question]) => ({
      question,
      why: "A leadership team weighs risk before it spends.",
      difficulty,
    })),
  },
];

/** The judging prompts already refused, so that a retry of one succeeds. */
const refused = new Set<string>();

const model: LanguageModel = {
  stream() {
    async function* text() {
      for (const piece of ["Say the ask in one breath, ", "then stop."]) {
        await wait();
        yield piece;
      }
    }
    const chunks = text();
    return {
      [Symbol.asyncIterator]: () => chunks,
      usage: { model: "harness", inputTokens: 100, outputTokens: 50 },
    };
  },
  async generate({ user, schema }) {
    await wait();
    const judging = schema.safeParse(REPLIES[0]).success;
    if (judging && user.includes("stumbles") && !refused.has(user)) {
      refused.add(user);
      throw new ProviderError("gemini", "http", false, 400);
    }
    const reply = REPLIES.find((r) => schema.safeParse(r).success);
    return {
      value: schema.parse(reply),
      model: "harness",
      inputTokens: 100,
      outputTokens: 50,
    };
  },
};

// One for the whole server, so a job is the same one at every step.
const shared = globalThis as unknown as {
  harnessTranscriber?: ReturnType<typeof fakeTranscriber>;
};

export function liveDeps(): Deps {
  const transcriber = (shared.harnessTranscriber ??= fakeTranscriber({
    words: words(),
  }));
  return {
    db: getDb(),
    env: process.env,
    now: () => new Date(),
    signUrl,
    acoustic: () => async (url) => {
      await wait();
      if (url.endsWith(SILENT)) return silence;
      return url.endsWith(OPENING)
        ? { ...acoustics, durationMs: 58_000 }
        : acoustics;
    },
    transcriber: () => ({
      ...transcriber,
      async poll(jobId) {
        await wait();
        return transcriber.poll(jobId);
      },
    }),
    languageModel: () => model,
  };
}
