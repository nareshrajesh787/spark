// @vitest-environment node
import { describe, expect, it } from "vitest";
import { measure } from "./measures";
import type { Word } from "./types";

const w = (text: string, startMs: number, endMs: number): Word => ({
  text,
  startMs,
  endMs,
  confidence: 1,
});
const noLimit = { limitMinSec: null, limitMaxSec: null };

describe("measure", () => {
  it("returns zeros for no words", () => {
    expect(measure([], { durationMs: 2000, ...noLimit })).toEqual({
      durationMs: 2000,
      wordCount: 0,
      speakingWpm: 0,
      articulationWpm: 0,
      paceWindows: [{ startMs: 0, endMs: 2000, wpm: 0 }],
      pauses: [],
      fillers: [],
      fillersPerMinute: 0,
      timeLimit: null,
      overByMs: 0,
    });
  });

  it("never divides by a zero duration", () => {
    const m = measure([], { durationMs: 0, ...noLimit });
    expect([m.speakingWpm, m.articulationWpm, m.fillersPerMinute]).toEqual([
      0, 0, 0,
    ]);
    expect(m.paceWindows).toEqual([]);
  });

  it("measures one word", () => {
    const m = measure([w("Hello.", 500, 1000)], {
      durationMs: 2000,
      ...noLimit,
    });
    expect(m.wordCount).toBe(1);
    expect(m.speakingWpm).toBe(30);
    expect(m.articulationWpm).toBe(120);
    expect(m.pauses).toEqual([]);
  });

  it("excludes pauses from the articulation rate and places them", () => {
    const m = measure(
      [
        w("We", 0, 500),
        w("won.", 500, 1000),
        w("Then", 31000, 31500),
        w("we", 31899, 32000),
        w("left", 32400, 33000),
      ],
      { durationMs: 60000, ...noLimit },
    );
    expect(m.pauses).toEqual([
      { startMs: 1000, endMs: 31000, placement: "between-sentences" },
      { startMs: 32000, endMs: 32400, placement: "mid-phrase" },
    ]);
    expect(m.speakingWpm).toBe(5);
    // 5 words in 33 s less 30.4 s of pauses.
    expect(m.articulationWpm).toBeCloseTo((5 / 2600) * 60000, 1);
  });

  it("looks past hesitations for the end of the sentence before a pause", () => {
    const placements = (...texts: string[]) =>
      measure(
        [
          ...texts.map((text, i) => w(text, i * 300, i * 300 + 300)),
          w("next", 5000, 5300),
        ],
        { durationMs: 10000, ...noLimit },
      ).pauses.map((p) => p.placement);

    expect(placements("done.", "um")).toEqual(["between-sentences"]);
    expect(placements("done.", "uh,", "uhm")).toEqual(["between-sentences"]);
    expect(placements("went", "um.")).toEqual(["mid-phrase"]);
    expect(placements("um")).toEqual(["between-sentences"]);
  });

  it("excludes fillers from the word count and rates", () => {
    const m = measure(
      [
        w("Um,", 0, 300),
        w("we", 300, 600),
        w("we", 600, 900),
        w("won", 900, 1200),
      ],
      { durationMs: 30000, ...noLimit },
    );
    expect(m.wordCount).toBe(2);
    expect(m.speakingWpm).toBe(4);
    expect(m.fillers.map((f) => f.text)).toEqual(["um", "we"]);
    expect(m.fillersPerMinute).toBe(4);
  });

  it("reports pace in 15 s windows", () => {
    const m = measure(
      [w("a", 0, 100), w("b", 14900, 15300), w("c", 29000, 29100)],
      {
        durationMs: 35000,
        ...noLimit,
      },
    );
    expect(m.paceWindows).toEqual([
      { startMs: 0, endMs: 15000, wpm: 4 },
      { startMs: 15000, endMs: 30000, wpm: 8 },
      { startMs: 30000, endMs: 35000, wpm: 0 },
    ]);
  });

  it("merges a last window under 5 s into the one before", () => {
    const m = measure([w("a", 33000, 33500)], {
      durationMs: 34000,
      ...noLimit,
    });
    expect(m.paceWindows.map((p) => [p.startMs, p.endMs])).toEqual([
      [0, 15000],
      [15000, 34000],
    ]);
    expect(m.paceWindows[1].wpm).toBeCloseTo(60000 / 19000, 1);
  });

  it("keeps a word timed past the measured duration in the last window", () => {
    const m = measure([w("a", 10100, 10300)], {
      durationMs: 10000,
      ...noLimit,
    });
    expect(m.paceWindows).toEqual([{ startMs: 0, endMs: 10000, wpm: 6 }]);
  });

  it("compares the duration with the time limit", () => {
    const at = (
      durationMs: number,
      limitMinSec: number | null,
      limitMaxSec: number | null,
    ) => {
      const m = measure([], { durationMs, limitMinSec, limitMaxSec });
      return [m.timeLimit, m.overByMs];
    };
    expect(at(59999, 60, 120)).toEqual(["under", 0]);
    expect(at(60000, 60, 120)).toEqual(["within", 0]);
    expect(at(120000, 60, 120)).toEqual(["within", 0]);
    expect(at(121500, 60, 120)).toEqual(["over", 1500]);
    expect(at(5000, null, 120)).toEqual(["within", 0]);
    expect(at(5000, 60, null)).toEqual(["under", 0]);
    expect(at(5000, null, null)).toEqual([null, 0]);
  });
});
