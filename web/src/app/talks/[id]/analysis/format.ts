// The words and sums of the feedback screens.
import { DAILY_ANALYSES, MONTHLY_AUDIO_MINUTES } from "@/analysis/allowance";
import { endsSentence, normalize } from "@/analysis/fillers";
import type { Filler, ScriptSection, Span, Word } from "@/analysis/types";
import { clockSeconds } from "@/talks/time";
import type { AnalysisData, AnalysisStatus } from "./types";

export const clockMs = (ms: number) => clockSeconds(Math.floor(ms / 1000));

const UNDER_WAY: AnalysisStatus[] = [
  "queued",
  "transcribing",
  "measuring",
  "judging",
];

export const isUnderWay = (status: AnalysisStatus | null | undefined) =>
  status != null && UNDER_WAY.includes(status);

export type Step = { label: string; state: "done" | "current" | "waiting" };

const STEPS = [
  ["Listening to your voice", "acoustics"],
  ["Writing down your words", "transcript"],
  ["Measuring pace and pauses", "measures"],
  ["Judging content and delivery", "judgment"],
  ["Writing your notes", "coaching"],
] as const;

/** What a run under way has done, judged by the results that have arrived. */
export function steps(data: AnalysisData): Step[] {
  const current = STEPS.findIndex(([, result]) => !data[result]);
  return STEPS.map(([label], i) => ({
    label,
    state:
      current === -1 || i < current
        ? "done"
        : i === current
          ? "current"
          : "waiting",
  }));
}

/** The button a take's row offers, by where its analysis has got to. */
export function rowLabel(status: AnalysisStatus | null): string {
  if (status === null) return "Get feedback";
  if (isUnderWay(status)) return "Feedback in progress";
  if (status === "done") return "See feedback";
  if (status === "failed") return "Feedback didn’t finish";
  if (status === "limited") return "Feedback is waiting";
  return "Not enough speech";
}

const FAILURES: [codes: string[], detail: string][] = [
  [
    ["submit-unknown", "transcription-rejected", "transcription-failed"],
    "Writing down your words didn’t finish.",
  ],
  [
    ["transcription-unavailable", "transcription-timeout"],
    "Writing down your words didn’t finish: the service we use was too slow.",
  ],
  [["judging-failed"], "Judging your take didn’t finish."],
  [["coaching-failed"], "Writing your notes didn’t finish."],
  [
    ["undecodable", "acoustic-rejected"],
    "We couldn’t read this recording’s audio.",
  ],
  [["too-long"], "This recording is too long to be analysed."],
  [["disabled", "not-configured"], "Feedback isn’t available right now."],
];

/** A moment in the viewer's own clock: "Dec 5, 9:30 AM". */
export const when = (date: Date) =>
  date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** A day of the UTC calendar, when budgets and allowances turn over. */
export const monthDay = (date: Date) =>
  date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

export type Problem = { title: string; detail: string };

/** Why there is no (finished) feedback, or null when all is well. */
export function problemText(data: AnalysisData, now: Date): Problem | null {
  const { status, errorCode, canRetry } = data;
  const retryAfter = data.retryAfter ? new Date(data.retryAfter) : null;
  if (status === "no-speech") {
    return {
      title: "Not enough speech to give feedback",
      detail:
        "Spark needs a few sentences it can hear. Check your microphone, then record a take of at least half a minute.",
    };
  }
  if (status === "limited") {
    const waiting = retryAfter !== null && retryAfter > now;
    if (errorCode === "email-unverified") {
      return {
        title: "Confirm your email to get feedback",
        detail:
          "Your take is saved. Open the link we emailed you, or send a new one from Settings, then ask again.",
      };
    }
    if (errorCode === "monthly-cap") {
      const month = retryAfter && monthDay(retryAfter);
      return {
        title: "Spark has used this month’s feedback budget",
        detail: `Your take is saved.${waiting ? ` Ask again from ${month}.` : " You can ask again now."}`,
      };
    }
    if (errorCode === "monthly-allowance") {
      return {
        title: "This month’s feedback minutes are used up",
        detail: `Each account gets ${MONTHLY_AUDIO_MINUTES} minutes of feedback a month, and this take doesn’t fit in what’s left. Your take is saved.${waiting ? ` Your minutes reset on ${monthDay(retryAfter)}.` : " You can ask again now."}`,
      };
    }
    return {
      title: "You’ve reached today’s limit",
      detail: `Each account gets ${DAILY_ANALYSES} analyses in 24 hours. Your take is saved.${waiting ? ` Ask again after ${when(retryAfter)}.` : " You can ask again now."}`,
    };
  }
  if (status === "failed") {
    const known = FAILURES.find(([codes]) => codes.includes(errorCode ?? ""));
    return {
      title: "Your feedback didn’t finish",
      detail: `${known?.[1] ?? "Something went wrong on our side."} Your recording is safe.${canRetry ? "" : " This take can’t be tried again."}`,
    };
  }
  if (isUnderWay(status) && canRetry) {
    return {
      title: "This is taking longer than it should",
      detail: "Your recording is safe. You can start the feedback again.",
    };
  }
  return null;
}

/** Shorter moments are too brief to follow without what surrounds them. */
const SHORT_MS = 3_000;
const AROUND_MS = 1_000;

/** What to play for a moment. */
export function playRange({ startMs, endMs }: Span, durationMs: number): Span {
  if (endMs - startMs >= SHORT_MS) return { startMs, endMs };
  return {
    startMs: Math.max(0, startMs - AROUND_MS),
    endMs: Math.min(durationMs, endMs + AROUND_MS),
  };
}

export function countFillers(fillers: Filler[]) {
  const counts = new Map<string, number>();
  for (const filler of fillers) {
    const text = filler.text.split(/\s+/).map(normalize).join(" ");
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  return [...counts]
    .map(([text, count]) => ({ text, count }))
    .sort((a, b) => b.count - a.count);
}

const LINE_PAUSE_MS = 1_500;

export type Line = Span & { words: Word[] };

/** The transcript in readable lines: at sentence ends and long pauses. */
export function transcriptLines(words: Word[]): Line[] {
  const lines: Line[] = [];
  let line: Word[] = [];
  words.forEach((word, i) => {
    line.push(word);
    const next = words[i + 1];
    if (
      !next ||
      line.length >= 40 ||
      endsSentence(word.text) ||
      next.startMs - word.endMs >= LINE_PAUSE_MS
    ) {
      lines.push({ startMs: line[0]!.startMs, endMs: word.endMs, words: line });
      line = [];
    }
  });
  return lines;
}

/** At least this share of a section's words, and it counts as said. */
const SAID = 0.7;

export const scriptState = ({
  covered,
  span,
}: ScriptSection): "said" | "partly" | "missed" =>
  !span ? "missed" : covered >= SAID ? "said" : "partly";

/** The take's length against the talk's time limit, in whole seconds. */
export function timeVerdict(
  durationMs: number,
  minSec: number | null,
  maxSec: number | null,
): { text: string; within: boolean } {
  const length = Math.floor(durationMs / 1000);
  const [min, max] = [minSec, maxSec].map((s) => s !== null && clockSeconds(s));
  if (maxSec !== null && length > maxSec) {
    return {
      text: `${clockSeconds(length - maxSec)} over your ${max} limit`,
      within: false,
    };
  }
  if (minSec !== null && length < minSec) {
    return {
      text: `${clockSeconds(minSec - length)} short of your ${min} minimum`,
      within: false,
    };
  }
  if (minSec !== null && maxSec !== null) {
    return { text: `Inside your ${min} to ${max} window`, within: true };
  }
  if (minSec !== null) {
    return { text: `Past your ${min} minimum`, within: true };
  }
  if (maxSec === null) {
    return { text: "No time limit set for this talk", within: true };
  }
  return {
    text:
      length === maxSec
        ? `Right on your ${max} limit`
        : `${clockSeconds(maxSec - length)} under your ${max} limit`,
    within: true,
  };
}

/** Moments that would read the same on their buttons, once each. */
export const distinctStarts = (moments: Span[]) =>
  moments.filter(
    (moment, i) =>
      moments.findIndex(
        (m) => clockMs(m.startMs) === clockMs(moment.startMs),
      ) === i,
  );

const COUNTS = ["", "one", "two", "three", "four"];

/** How a level moved since an earlier take, in words (the icon is its twin). */
export function changeText(
  before: number,
  now: number,
  since: string,
): { direction: "up" | "same" | "down"; text: string } {
  const by = Math.abs(now - before);
  const levels = `${COUNTS[by] ?? by} ${by === 1 ? "level" : "levels"}`;
  if (now > before)
    return { direction: "up", text: `Up ${levels} since ${since}` };
  if (now < before) {
    return { direction: "down", text: `Down ${levels} since ${since}` };
  }
  return { direction: "same", text: `Same as ${since}` };
}

const wordsOf = (title: string) =>
  new Set(title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/**
 * Whether a fix was given before: at least half of the words of the shorter
 * title are in the other, ignoring case.
 */
export function fixNote(title: string, before: string[]): "back" | "new" {
  const words = wordsOf(title);
  return before.some((earlier) => {
    const other = wordsOf(earlier);
    const shorter = words.size <= other.size ? words : other;
    const longer = shorter === words ? other : words;
    if (shorter.size === 0) return false;
    let shared = 0;
    for (const word of shorter) if (longer.has(word)) shared++;
    return shared * 2 >= shorter.size;
  })
    ? "back"
    : "new";
}
