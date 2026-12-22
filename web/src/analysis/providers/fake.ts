// Providers that call nobody, for tests and for running without keys.
import type { Word } from "../types";
import { InvalidOutputError } from "./errors";
import { describeIssues, type ChatTurn, type LanguageModel } from "./model";
import type { Transcriber } from "./transcriber";

const moment = { startMs: 0, endMs: 2_000 };
const judged = {
  level: 3,
  evidence: "A sample judgment from the stand-in model.",
  moments: [moment],
};

/** One reply for each thing Spark asks a model. */
const SAMPLE_REPLIES = [
  { content: judged, organization: judged },
  {
    fixes: [
      {
        title: "Open with your main point",
        why: "Listeners follow the rest when they know where it is going.",
        how: "Say the point in your first sentence, then support it.",
        moment,
      },
    ],
    strengths: [{ text: "You started without hesitating.", moment }],
    otherIssues: [],
  },
  {
    questions: (
      ["friendly", "friendly", "pointed", "pointed", "hard"] as const
    ).map((difficulty, i) => ({
      question: `Sample question ${i + 1} from the stand-in model?`,
      why: "An audience often wants to know this.",
      difficulty,
    })),
  },
];

const SAMPLE_CHAT = [
  "Make your ask the last thing they hear. ",
  "Listen to how it ends now at [0:40-0:52].",
];

export type FakeModel = LanguageModel & {
  requests: { system: string; user: string; history?: ChatTurn[] }[];
};

/**
 * Gives `replies` in turn, throwing those that are errors; a streamed reply is a
 * string or a list of its pieces. Without them, gives a sample reply that fits
 * whatever is asked.
 */
export function fakeModel(replies?: unknown[]): FakeModel {
  const requests: FakeModel["requests"] = [];
  const queue = replies && [...replies];
  return {
    requests,
    stream({ system, user, history, signal }) {
      requests.push({ system, user, history });
      const reply = queue ? queue.shift() : SAMPLE_CHAT;
      let done = false;
      async function* text() {
        if (reply === undefined) throw new Error("No reply left");
        if (reply instanceof Error) throw reply;
        for (const chunk of [reply].flat() as string[]) {
          signal?.throwIfAborted();
          yield chunk;
        }
        done = true;
      }
      const chunks = text();
      return {
        [Symbol.asyncIterator]: () => chunks,
        get usage() {
          return done
            ? { model: "fake-model", inputTokens: 100, outputTokens: 50 }
            : undefined;
        },
      };
    },
    async generate({ system, user, schema }) {
      requests.push({ system, user });
      if (queue && queue.length === 0) throw new Error("No reply left");
      const reply = queue
        ? queue.shift()
        : SAMPLE_REPLIES.find((sample) => schema.safeParse(sample).success);
      if (reply instanceof Error) throw reply;
      const usage = { model: "fake-model", inputTokens: 100, outputTokens: 50 };
      const parsed = schema.safeParse(reply);
      if (!parsed.success) {
        throw new InvalidOutputError(describeIssues(parsed.error), usage);
      }
      return { value: parsed.data, ...usage };
    },
  };
}

export function fakeTranscriber({
  words,
  pendingPolls = 0,
}: {
  words: Word[];
  pendingPolls?: number;
}): Transcriber & {
  submitted: string[];
  /** The `endAtMs` of each submission. */
  ends: (number | undefined)[];
  removed: string[];
} {
  const submitted: string[] = [];
  const ends: (number | undefined)[] = [];
  const removed: string[] = [];
  let pending = pendingPolls;
  return {
    submitted,
    ends,
    removed,
    async submit(audioUrl, options) {
      submitted.push(audioUrl);
      ends.push(options?.endAtMs);
      return `fake-job-${submitted.length}`;
    },
    async poll(jobId) {
      if (pending > 0) {
        pending -= 1;
        return "pending";
      }
      return { words, language: "en", providerJobId: jobId };
    },
    async remove(jobId) {
      removed.push(jobId);
    },
  };
}
