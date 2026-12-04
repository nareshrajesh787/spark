import { isHesitation, normalize } from "./fillers";
import type { Alignment, ScriptSection, Word } from "./types";

const MAX_SECTION_WORDS = 60;
/** More than this, as a script of one-line paragraphs has, are merged. */
const MAX_SECTIONS = 200;
const CONTENT_WEIGHT = 5;
const SMALL_WEIGHT = 1;
/** How close another match must be for a matched small word to be believed. */
const NEIGHBOUR_TOKENS = 3;
/** A longer run of speech than this splits a section's matches into clusters. */
const CLUSTER_GAP_TOKENS = 25;
/** Below this share of its content words, a section counts as not said. */
const MIN_CONTENT_SHARE = 0.25;

const SMALL_WORDS = new Set(
  (
    "a an and are as at be been but by can do for from had has have he her his i if in is it its " +
    "me my no not of on or our she so that the their them then there these they this those to " +
    "us was we were what when where which who will with would you your"
  ).split(" "),
);

type Token = { key: string; small: boolean };
/** A script token matched to a spoken one, by their positions. */
type Match = { script: number; spoken: number };

/** Null when the script has no words in it. */
export function alignScript(script: string, words: Word[]): Alignment | null {
  const sections = merge(
    splitSections(script).filter((text) => tokenize(text).length > 0),
  ).map((text) => ({ text, tokens: tokenize(text) }));
  if (sections.length === 0) return null;

  const scriptTokens = sections.flatMap((section) => section.tokens);
  // Each spoken token remembers which word it came from.
  const spoken = words.flatMap((word, wordIndex) =>
    tokenize(word.text).map((token) => ({ ...token, wordIndex })),
  );
  const matches = believable(matchInOrder(scriptTokens, spoken), scriptTokens);

  let offset = 0;
  let next = 0;
  let covered = 0;
  let total = 0;
  const result: ScriptSection[] = sections.map(({ text, tokens }, index) => {
    offset += tokens.length;
    const own: Match[] = [];
    while (next < matches.length && matches[next].script < offset)
      own.push(matches[next++]);

    const kept = said(own, tokens, scriptTokens);
    const weight = weigh(tokens);
    const matched = weigh(kept.map((match) => scriptTokens[match.script]));
    total += weight;
    covered += matched;
    const span = kept.length
      ? {
          startMs: words[spoken[kept[0].spoken].wordIndex].startMs,
          endMs: words[spoken[kept[kept.length - 1].spoken].wordIndex].endMs,
        }
      : null;
    return { index, text, covered: matched / weight, span };
  });

  return { sections: result, coverage: covered / total };
}

const weightOf = (token: Token) =>
  token.small ? SMALL_WEIGHT : CONTENT_WEIGHT;
const weigh = (tokens: Token[]) =>
  tokens.reduce((sum, token) => sum + weightOf(token), 0);

/** Paragraphs, with long ones cut into pieces of at most 60 words. */
function splitSections(script: string): string[] {
  return script
    .split(/\r?\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .flatMap(splitLong);
}

/** Joins neighbours until there are no more than `MAX_SECTIONS`. */
function merge(sections: string[]): string[] {
  const size = Math.ceil(sections.length / MAX_SECTIONS);
  if (size <= 1) return sections;
  return Array.from({ length: Math.ceil(sections.length / size) }, (_, i) =>
    sections.slice(i * size, (i + 1) * size).join("\n\n"),
  );
}

function splitLong(paragraph: string): string[] {
  const words = [...paragraph.matchAll(/\S+/g)];
  const pieces: string[] = [];
  let first = 0;
  while (words.length - first > MAX_SECTION_WORDS) {
    // The last sentence end that fits, or failing that, a plain cut.
    let last = first + MAX_SECTION_WORDS - 1;
    while (last >= first && !/[.!?]["'”’)\]]*$/.test(words[last][0])) last--;
    if (last < first) last = first + MAX_SECTION_WORDS - 1;
    pieces.push(
      paragraph.slice(
        words[first].index,
        words[last].index + words[last][0].length,
      ),
    );
    first = last + 1;
  }
  if (first < words.length) pieces.push(paragraph.slice(words[first].index));
  return pieces;
}

function tokenize(text: string): Token[] {
  return text
    .split(/[^\p{L}\p{N}'’]+/u)
    .map(normalize)
    .filter((word) => word && !isHesitation(word))
    .map((word) => ({ key: stem(word), small: SMALL_WORDS.has(word) }));
}

/** A rough stem, so that "organise", "organising" and "organisation" match. */
function stem(word: string): string {
  let base = word.replace(/'s$/, "").replaceAll("'", "");
  base = base.replace(/(?<=...)(ing|ed|es|s)$/, "");
  base = base
    .replace(/(?<=..)([b-df-hj-np-tv-z])\1$/, "$1")
    .replace(/(?<=...)e$/, "");
  return base.slice(0, 6);
}

/** The heaviest set of matching tokens that keeps both orders (a weighted LCS). */
function matchInOrder(script: Token[], spoken: Token[]): Match[] {
  const ids = new Map<string, number>();
  const idOf = ({ key }: Token) =>
    ids.get(key) ?? ids.set(key, ids.size).size - 1;
  const a = Int32Array.from(script, idOf);
  const b = Int32Array.from(spoken, idOf);
  const width = b.length;

  const MATCH = 1;
  const SKIP_SCRIPT = 2;
  const SKIP_SPOKEN = 3;
  const steps = new Uint8Array(a.length * width);
  // One row of scores: before cell j is written it still holds the row above.
  const scores = new Int32Array(width + 1);
  for (let i = 0; i < a.length; i++) {
    const weight = weightOf(script[i]);
    let diagonal = 0;
    for (let j = 0; j < width; j++) {
      const above = scores[j + 1];
      const left = scores[j];
      // Ties skip the later script token, so repeated text matches its first use.
      let best = above;
      let step = SKIP_SCRIPT;
      if (left > best) {
        best = left;
        step = SKIP_SPOKEN;
      }
      if (a[i] === b[j] && diagonal + weight > best) {
        best = diagonal + weight;
        step = MATCH;
      }
      scores[j + 1] = best;
      steps[i * width + j] = step;
      diagonal = above;
    }
  }

  const matches: Match[] = [];
  let i = a.length - 1;
  let j = width - 1;
  while (i >= 0 && j >= 0) {
    const step = steps[i * width + j];
    if (step === MATCH) matches.push({ script: i--, spoken: j-- });
    else if (step === SKIP_SCRIPT) i--;
    else j--;
  }
  return matches.reverse();
}

const near = (a: Match, b: Match | undefined) =>
  b !== undefined &&
  Math.abs(a.script - b.script) <= NEIGHBOUR_TOKENS &&
  Math.abs(a.spoken - b.spoken) <= NEIGHBOUR_TOKENS;

/** Drops small words matched on their own, which any speech would produce. */
function believable(matches: Match[], script: Token[]): Match[] {
  return matches.filter(
    (match, i) =>
      !script[match.script].small ||
      near(match, matches[i - 1]) ||
      near(match, matches[i + 1]),
  );
}

/**
 * The matches that show a section was said: stray ones far from the rest are
 * dropped, and so is the whole section if too few of its content words remain,
 * or if no two of them were said close together.
 */
function said(matches: Match[], section: Token[], script: Token[]): Match[] {
  const clusters: Match[][] = [];
  for (const match of matches) {
    const cluster = clusters.at(-1);
    if (
      cluster &&
      match.spoken - cluster[cluster.length - 1].spoken <= CLUSTER_GAP_TOKENS
    ) {
      cluster.push(match);
    } else {
      clusters.push([match]);
    }
  }
  const largest = Math.max(0, ...clusters.map((cluster) => cluster.length));
  const kept = clusters
    .filter((c) => c.length > 2 || c.length === largest)
    .flat();

  const content = section.filter((token) => !token.small).length;
  const found = kept.filter((match) => !script[match.script].small).length;
  const onlyStrays =
    section.length > 1 && !kept.some((match, i) => near(match, kept[i + 1]));
  return onlyStrays || (content > 0 && found < content * MIN_CONTENT_SHARE)
    ? []
    : kept;
}
