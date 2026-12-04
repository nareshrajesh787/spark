import { endsSentence, findFillers, isHesitation, normalize } from "./fillers";
import type { Measures, Pause, Word } from "./types";

const PAUSE_MS = 400;
const PACE_WINDOW_MS = 15_000;
const MIN_LAST_WINDOW_MS = 5_000;

const perMinute = (count: number, ms: number) =>
  ms > 0 ? (count * 60_000) / ms : 0;

/** `words` are in time order, as the transcript gives them. */
export function measure(
  words: Word[],
  opts: {
    durationMs: number;
    limitMinSec: number | null;
    limitMaxSec: number | null;
  },
): Measures {
  const { durationMs } = opts;
  const { fillers, indices } = findFillers(words);
  const counted = words.filter((_, i) => !indices.has(i));

  const pauses: Pause[] = [];
  for (let i = 1; i < words.length; i++) {
    const startMs = words[i - 1].endMs;
    const endMs = words[i].startMs;
    if (endMs - startMs < PAUSE_MS) continue;
    // "Done. Um..." is still a pause after "Done."
    let last = i - 1;
    while (last >= 0 && isHesitation(normalize(words[last].text))) last--;
    const placement =
      last < 0 || endsSentence(words[last].text)
        ? "between-sentences"
        : "mid-phrase";
    pauses.push({ startMs, endMs, placement });
  }
  // From the first word to the last, so silence at either end is left out too.
  const spokenMs = words.length
    ? words[words.length - 1].endMs - words[0].startMs
    : 0;
  const articulatingMs = pauses.reduce(
    (ms, p) => ms - (p.endMs - p.startMs),
    spokenMs,
  );

  return {
    durationMs,
    wordCount: counted.length,
    speakingWpm: perMinute(counted.length, durationMs),
    articulationWpm: perMinute(counted.length, articulatingMs),
    paceWindows: paceWindows(counted, durationMs),
    pauses,
    fillers,
    fillersPerMinute: perMinute(fillers.length, durationMs),
    ...timeLimit(opts),
  };
}

function paceWindows(
  words: Word[],
  durationMs: number,
): Measures["paceWindows"] {
  if (durationMs <= 0) return [];
  let count = Math.ceil(durationMs / PACE_WINDOW_MS);
  if (
    count > 1 &&
    durationMs - (count - 1) * PACE_WINDOW_MS < MIN_LAST_WINDOW_MS
  )
    count--;

  const totals = new Array<number>(count).fill(0);
  for (const word of words) {
    const middle = (word.startMs + word.endMs) / 2;
    totals[Math.min(count - 1, Math.floor(middle / PACE_WINDOW_MS))]++;
  }
  return totals.map((total, i) => {
    const startMs = i * PACE_WINDOW_MS;
    const endMs = i === count - 1 ? durationMs : startMs + PACE_WINDOW_MS;
    return { startMs, endMs, wpm: perMinute(total, endMs - startMs) };
  });
}

function timeLimit({
  durationMs,
  limitMinSec,
  limitMaxSec,
}: Parameters<typeof measure>[1]): Pick<Measures, "timeLimit" | "overByMs"> {
  if (limitMinSec === null && limitMaxSec === null)
    return { timeLimit: null, overByMs: 0 };
  if (limitMaxSec !== null && durationMs > limitMaxSec * 1000) {
    return { timeLimit: "over", overByMs: durationMs - limitMaxSec * 1000 };
  }
  const under = limitMinSec !== null && durationMs < limitMinSec * 1000;
  return { timeLimit: under ? "under" : "within", overByMs: 0 };
}
