// @vitest-environment node
import { describe, expect, it } from "vitest";
import { alignScript } from "./alignment";
import type { Word } from "./types";

/** One word per 500 ms. */
const say = (line: string): Word[] =>
  line
    .split(/\s+/)
    .filter(Boolean)
    .map((text, i) => ({
      text,
      startMs: i * 500,
      endMs: i * 500 + 400,
      confidence: 1,
    }));

const intro =
  "Good morning everyone. Today I want to talk about our harbour and the people who keep it working.";
const middle =
  "Fishing boats leave before sunrise, carrying crews who have repaired nets through the whole winter.";
const close =
  "So please support the new dredging budget when the council votes next Thursday evening.";
const script = `${intro}\n\n${middle}\n\n${close}`;

describe("alignScript", () => {
  it("returns null for an empty script", () => {
    expect(alignScript("", say("hello"))).toBeNull();
    expect(alignScript(" \n\n ... ", say("hello"))).toBeNull();
  });

  it("covers nothing when nothing was said", () => {
    const a = alignScript(script, []);
    expect(a?.coverage).toBe(0);
    expect(a?.sections.map((s) => [s.covered, s.span])).toEqual([
      [0, null],
      [0, null],
      [0, null],
    ]);
  });

  it("covers a script read word for word, with spans", () => {
    const a = alignScript(script, say(script))!;
    expect(a.coverage).toBe(1);
    expect(a.sections.map((s) => s.index)).toEqual([0, 1, 2]);
    expect(a.sections.map((s) => s.text)).toEqual([intro, middle, close]);
    expect(a.sections[0].span).toEqual({ startMs: 0, endMs: 17 * 500 + 400 });
    expect(a.sections[1].span?.startMs).toBe(18 * 500);
  });

  it("matches a single word", () => {
    expect(alignScript("Hello.", say("hello"))?.coverage).toBe(1);
  });

  it("marks a skipped section as not covered", () => {
    const a = alignScript(script, say(`${intro} ${close}`))!;
    expect(a.sections[0].covered).toBe(1);
    expect(a.sections[1]).toMatchObject({ covered: 0, span: null });
    expect(a.sections[2].covered).toBe(1);
    expect(a.coverage).toBeGreaterThan(0.55);
    expect(a.coverage).toBeLessThan(0.75);
  });

  it("matches in order, so only one of two swapped sections is covered", () => {
    const a = alignScript(script, say(`${intro} ${close} ${middle}`))!;
    expect(a.sections[0].covered).toBe(1);
    const [b, c] = [a.sections[1].covered, a.sections[2].covered];
    expect(Math.max(b, c)).toBe(1);
    expect(Math.min(b, c)).toBe(0);
  });

  it("tolerates insertions and keeps the span around them", () => {
    const aside =
      "which honestly reminds me of a story my grandmother used to tell";
    const a = alignScript(
      script,
      say(`${intro} um ${aside} ${middle} ${close}`),
    )!;
    expect(a.sections.every((s) => s.covered > 0.9)).toBe(true);
    expect(a.sections[1].span?.startMs).toBe((18 + 1 + 12) * 500);
  });

  it("does not stretch a span out to a stray later match", () => {
    const filler = "zebra ".repeat(30);
    const a = alignScript(
      "Fishing boats leave before sunrise.",
      say(`fishing boats leave before ${filler} sunrise`),
    )!;
    expect(a.sections[0].span).toEqual({ startMs: 0, endMs: 3 * 500 + 400 });
    expect(a.sections[0].covered).toBeLessThan(1);
  });

  it("does not cover a section matched only by single stray words", () => {
    const apart = "zebra ".repeat(8);
    const a = alignScript(
      "Fishing boats leave harbour.",
      say(`fishing ${apart} leave ${apart}`),
    )!;
    expect(a.sections[0]).toMatchObject({ covered: 0, span: null });
    expect(a.coverage).toBe(0);
  });

  it("merges tiny paragraphs into at most 200 sections, losing no text", () => {
    const script = Array.from({ length: 5000 }, (_, i) => `p${i}.`).join(
      "\n\n",
    );
    const a = alignScript(script, [])!;
    expect(a.sections.length).toBeLessThanOrEqual(200);
    expect(a.sections.flatMap((s) => s.text.split(/\s+/))).toEqual(
      script.split(/\s+/),
    );
    expect(a.sections.map((s) => s.index)).toEqual(a.sections.map((_, i) => i));
  });

  it("tolerates paraphrase and changed word endings", () => {
    const spoken =
      "morning everyone I wanted to talk today about the harbour and people keeping it working " +
      "boats leaving before sunrise carry a crew that repaired the net all winter " +
      "please support this dredging budget when council vote on Thursday";
    const a = alignScript(script, say(spoken))!;
    for (const section of a.sections) {
      expect(section.covered).toBeGreaterThan(0.5);
      expect(section.span).not.toBeNull();
    }
  });

  it("covers nothing for unrelated speech that shares small words", () => {
    const spoken =
      "the cat sat on a mat and I want to go to the shop when it is open so we can";
    const a = alignScript(script, say(spoken))!;
    expect(a.coverage).toBe(0);
  });

  it("splits paragraphs longer than 60 words, at sentence ends where it can", () => {
    const sentence = (n: number) => `Sentence ${"word ".repeat(n - 2)}end.`;
    const a = alignScript(
      `${sentence(40)} ${sentence(30)}\r\n\r\n${"run ".repeat(130)}`,
      [],
    )!;
    expect(a.sections.map((s) => s.text.split(/\s+/).length)).toEqual([
      40, 30, 60, 60, 10,
    ]);
    expect(a.sections[0].text).toBe(sentence(40));
  });

  it("aligns a 50,000-character script in under 2 s", () => {
    let long = "";
    for (let i = 0; long.length < 50_000; i++) {
      long += `w${(i * 7919) % 3001} the ${i % 12 === 11 ? "end.\n\n" : ""}`;
    }
    long = long.slice(0, 50_000);
    const spoken = say(long).slice(0, 3000);
    const started = performance.now();
    const a = alignScript(long, spoken)!;
    expect(performance.now() - started).toBeLessThan(2000);
    expect(a.sections[0].covered).toBe(1);
    expect(a.sections.at(-1)?.covered).toBe(0);
  });
});
