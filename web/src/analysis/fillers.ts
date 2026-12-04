import type { Filler, Word } from "./types";

const MARKER_PAUSE_MS = 250;
const HESITATION = /^(u+h*m+|u+h+|e+r+m+|h+m+)$/;
const MARKERS = new Set(["like", "so", "basically", "actually"]);
/** After one of these, "like" is doing ordinary work ("I like", "looks like"). */
const BEFORE_REAL_LIKE = new Set(
  [
    "i you we they he she it who",
    "i'd you'd we'd they'd he'd she'd would",
    "like likes liked love loves loved",
    "look looks looked looking feel feels felt feeling",
    "sound sounds sounded seem seems seemed",
    "taste tastes tasted smell smells smelled",
  ]
    .join(" ")
    .split(" "),
);

/** Lower case, without punctuation other than apostrophes. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replaceAll("’", "'")
    .replace(/[^\p{L}\p{N}']/gu, "");
}

export const isHesitation = (normalized: string) => HESITATION.test(normalized);

export const endsSentence = (text: string) => /[.!?]["'”’)\]]*$/.test(text);

/** Fillers in time order, and the indices of the words they take up. */
export function findFillers(words: Word[]): {
  fillers: Filler[];
  indices: Set<number>;
} {
  const said = words.map((word) => normalize(word.text));
  const indices = new Set<number>();
  const found: { first: number; last: number }[] = [];

  const add = (first: number, last: number) => {
    found.push({ first, last });
    for (let i = first; i <= last; i++) indices.add(i);
  };

  /** A comma or a pause between word `i` and the one after it. */
  const breakAfter = (i: number) =>
    i >= 0 &&
    i + 1 < words.length &&
    (words[i].text.endsWith(",") ||
      words[i + 1].startMs - words[i].endMs >= MARKER_PAUSE_MS);
  const setOff = (first: number, last: number) =>
    breakAfter(first - 1) || breakAfter(last);

  for (let i = 0; i < words.length; i++) {
    if (isHesitation(said[i])) {
      add(i, i);
    } else if (
      said[i] === "you" &&
      said[i + 1] === "know" &&
      setOff(i, i + 1)
    ) {
      add(i, i + 1);
      i++;
    } else if (MARKERS.has(said[i]) && setOff(i, i)) {
      if (said[i] !== "like" || !BEFORE_REAL_LIKE.has(said[i - 1])) add(i, i);
    }
  }

  const repeats = (first: number, length: number) => {
    for (let i = first; i < first + length; i++) {
      if (indices.has(i) || !said[i] || said[i] !== said[i + length])
        return false;
      if (endsSentence(words[i].text)) return false;
    }
    return true;
  };
  for (let i = 0; i < words.length; i++) {
    if (repeats(i, 1)) {
      add(i, i);
    } else if (repeats(i, 2)) {
      add(i, i + 1);
      i++;
    }
  }

  const fillers = found
    .sort((a, b) => a.first - b.first)
    .map(({ first, last }) => ({
      startMs: words[first].startMs,
      endMs: words[last].endMs,
      text: said.slice(first, last + 1).join(" "),
    }));
  return { fillers, indices };
}
