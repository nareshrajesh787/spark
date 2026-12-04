// @vitest-environment node
import { describe, expect, it } from "vitest";
import { findFillers } from "./fillers";
import type { Word } from "./types";

/** Back-to-back words with 50 ms gaps; "|400" adds a gap of 400 ms instead. */
function say(line: string): Word[] {
  let at = 0;
  let gap = 0;
  const words: Word[] = [];
  for (const token of line.split(" ")) {
    if (token.startsWith("|")) {
      gap = Number(token.slice(1));
      continue;
    }
    const startMs = words.length === 0 ? 0 : at + (gap || 50);
    at = startMs + 300;
    gap = 0;
    words.push({ text: token, startMs, endMs: at, confidence: 1 });
  }
  return words;
}

const texts = (line: string) =>
  findFillers(say(line)).fillers.map((f) => f.text);

describe("findFillers", () => {
  it("finds nothing in no words", () => {
    expect(findFillers([])).toEqual({ fillers: [], indices: new Set() });
  });

  it("always counts hesitations, with their timestamps", () => {
    expect(
      findFillers(say("Um, the uh plan erm is hmm. Umm")).fillers.map(
        (f) => f.text,
      ),
    ).toEqual(["um", "uh", "erm", "hmm", "umm"]);
    expect(findFillers(say("the um plan")).fillers).toEqual([
      { startMs: 350, endMs: 650, text: "um" },
    ]);
  });

  it("counts 'uhm', but not a lone 'mm'", () => {
    expect(texts("the uhm plan")).toEqual(["uhm"]);
    expect(texts("the mm plan")).toEqual([]);
    expect(texts("the, mm, plan")).toEqual([]);
  });

  it("does not count ordinary words that look like hesitations", () => {
    expect(texts("her human era uh-huh summer")).toEqual([]);
  });

  it("leaves legitimate uses of the marker words alone", () => {
    expect(texts("I like apples and it was so good")).toEqual([]);
    expect(
      texts("this is basically what you know about what actually happened"),
    ).toEqual([]);
    expect(texts("tools like these help")).toEqual([]);
  });

  it("counts markers set off by a comma on either side", () => {
    expect(texts("it was, like huge")).toEqual(["like"]);
    expect(texts("So, we begin")).toEqual(["so"]);
    expect(texts("it is basically, done")).toEqual(["basically"]);
    expect(texts("we actually, won")).toEqual(["actually"]);
  });

  it("counts markers set off by a pause of 250 ms, not less", () => {
    expect(texts("it was |250 like huge")).toEqual(["like"]);
    expect(texts("it was like |250 huge")).toEqual(["like"]);
    expect(texts("it was |249 like |249 huge")).toEqual([]);
  });

  it("treats 'you know' as one filler when set off", () => {
    expect(findFillers(say("it is, you know, hard")).fillers).toEqual([
      { startMs: 700, endMs: 1350, text: "you know" },
    ]);
    expect(findFillers(say("it is, you know, hard")).indices).toEqual(
      new Set([2, 3]),
    );
    expect(texts("do you know the answer")).toEqual([]);
  });

  it("never counts 'like' after a pronoun or a verb of preference", () => {
    for (const line of [
      "I like, apples",
      "it looks like, rain",
      "we would like, to",
      "they really love |300 it I’d like |300 that",
      "that sounds like, fun",
    ]) {
      expect(texts(line)).toEqual([]);
    }
  });

  it("counts immediate repeats of a word, keeping the last one", () => {
    const found = findFillers(say("the the The plan"));
    expect(found.fillers.map((f) => f.text)).toEqual(["the", "the"]);
    expect(found.indices).toEqual(new Set([0, 1]));
  });

  it("counts a repeated two-word start once", () => {
    const found = findFillers(say("I was, I was going"));
    expect(found.fillers).toEqual([{ startMs: 0, endMs: 650, text: "i was" }]);
    expect(found.indices).toEqual(new Set([0, 1]));
  });

  it("does not count a repeat across a sentence end", () => {
    expect(texts("I said no. No one came. We tried. We tried hard")).toEqual(
      [],
    );
  });
});
