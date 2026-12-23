import { describe, expect, it } from "vitest";
import {
  changeText,
  clockMs,
  countFillers,
  distinctStarts,
  fixNote,
  playRange,
  problemText,
  rowLabel,
  scriptState,
  steps,
  timeVerdict,
  transcriptLines,
} from "./format";
import { finished, underWay } from "./testing";

const states = (change: Parameters<typeof underWay>[0]) =>
  steps(underWay(change)).map((step) => step.state);

describe("steps", () => {
  it("starts with listening to the voice", () => {
    expect(states({})).toEqual([
      "current",
      "waiting",
      "waiting",
      "waiting",
      "waiting",
    ]);
  });

  it("moves on as results arrive", () => {
    const { acoustics, transcript, measures, judgment } = finished();

    expect(
      states({ status: "judging", acoustics, transcript, measures, judgment }),
    ).toEqual(["done", "done", "done", "done", "current"]);
  });
});

describe("rowLabel", () => {
  it.each([
    [null, "Get feedback"],
    ["queued", "Feedback in progress"],
    ["judging", "Feedback in progress"],
    ["done", "See feedback"],
    ["failed", "Feedback didn’t finish"],
    ["limited", "Feedback is waiting"],
    ["no-speech", "Not enough speech"],
  ] as const)("reads %s as %s", (status, label) => {
    expect(rowLabel(status)).toBe(label);
  });
});

describe("problemText", () => {
  const said = (change: Parameters<typeof underWay>[0]) => {
    const problem = problemText(underWay(change), new Date("2026-12-04T12:00"));
    return `${problem?.title} ${problem?.detail}`;
  };

  it("says nothing about a run under way or done", () => {
    expect(problemText(underWay(), new Date())).toBeNull();
    expect(problemText(finished(), new Date())).toBeNull();
  });

  it("asks for more speech", () => {
    expect(said({ status: "no-speech" })).toMatch(/Not enough speech/);
  });

  it("says when the daily limit lifts, and that the take is saved", () => {
    const text = said({
      status: "limited",
      errorCode: "daily-limit",
      retryAfter: new Date("2026-12-05T09:30").toISOString(),
    });

    expect(text).toMatch(/10 analyses/);
    expect(text).toMatch(/take is saved/i);
    expect(text).toMatch(/Dec 5, 9:30 AM/);
  });

  it("says when the account’s minutes reset, and that the take is saved", () => {
    const text = said({
      status: "limited",
      errorCode: "monthly-allowance",
      retryAfter: "2027-01-01T00:00:00.000Z",
    });

    expect(text).toMatch(/30 minutes/);
    expect(text).toMatch(/take is saved/i);
    expect(text).toMatch(/reset on January 1/);
  });

  it("names the month the budget returns", () => {
    expect(
      said({
        status: "limited",
        errorCode: "monthly-cap",
        retryAfter: "2027-01-01T00:00:00.000Z",
      }),
    ).toMatch(/January 1/);
  });

  it.each([
    ["transcription-failed", /writing down your words/i],
    ["coaching-failed", /your notes/i],
    ["undecodable", /read this recording/i],
    ["too-long", /too long/i],
    ["not-configured", /isn’t available/i],
    ["something-new", /didn’t finish/i],
  ])("explains %s without showing the code", (errorCode, words) => {
    const text = said({ status: "failed", errorCode });

    expect(text).toMatch(words);
    expect(text).not.toContain(errorCode);
  });

  it("says a lost run is taking too long", () => {
    expect(said({ status: "judging", canRetry: true })).toMatch(
      /longer than it should/,
    );
  });
});

describe("playRange", () => {
  it("plays a long moment as it is", () => {
    expect(playRange({ startMs: 5_000, endMs: 12_000 }, 60_000)).toEqual({
      startMs: 5_000,
      endMs: 12_000,
    });
  });

  it("gives a short moment a second either side, inside the take", () => {
    expect(playRange({ startMs: 400, endMs: 700 }, 60_000)).toEqual({
      startMs: 0,
      endMs: 1_700,
    });
    expect(playRange({ startMs: 59_500, endMs: 59_900 }, 60_000)).toEqual({
      startMs: 58_500,
      endMs: 60_000,
    });
  });
});

describe("small readings", () => {
  it("writes a time into the take", () => {
    expect(clockMs(72_900)).toBe("1:12");
  });

  it("counts fillers by word, most used first", () => {
    const at = (text: string) => ({ startMs: 0, endMs: 1, text });

    expect(countFillers([at("Um,"), at("like"), at("um")])).toEqual([
      { text: "um", count: 2 },
      { text: "like", count: 1 },
    ]);
  });

  it("splits the transcript at sentences and long pauses", () => {
    const lines = transcriptLines(finished().transcript!.words);

    expect(
      lines.map((line) => line.words.map((w) => w.text).join(" ")),
    ).toEqual(["Rivers um matter.", "Banks hold."]);
    expect(lines[1]).toMatchObject({ startMs: 20_000 });
  });

  it("says how much of a section was said", () => {
    expect(finished().alignment!.sections.map(scriptState)).toEqual([
      "said",
      "partly",
      "missed",
    ]);
  });

  it.each([
    [60_000, null, 50, "0:10 over your 0:50 limit"],
    [45_000, null, 50, "0:05 under your 0:50 limit"],
    [50_000, null, 50, "Right on your 0:50 limit"],
    [30_000, 40, null, "0:10 short of your 0:40 minimum"],
    [45_000, 40, null, "Past your 0:40 minimum"],
    [45_000, 40, 50, "Inside your 0:40 to 0:50 window"],
    [45_000, null, null, "No time limit set for this talk"],
  ])("judges %i ms against %s to %s", (durationMs, min, max, text) => {
    expect(timeVerdict(durationMs, min, max).text).toBe(text);
  });
});

describe("distinctStarts", () => {
  it("offers one moment for each time shown, the first found", () => {
    const moments = [
      { startMs: 90_000, endMs: 96_000 },
      { startMs: 48_000, endMs: 52_000 },
      { startMs: 90_400, endMs: 96_000 },
    ];

    expect(distinctStarts(moments)).toEqual(moments.slice(0, 2));
  });
});

describe("changeText", () => {
  it("says which way a level moved, in words", () => {
    expect(changeText(3, 4, "Take 2")).toEqual({
      direction: "up",
      text: "Up one level since Take 2",
    });
    expect(changeText(3, 3, "Baseline")).toEqual({
      direction: "same",
      text: "Same as Baseline",
    });
    expect(changeText(4, 3, "Take 2")).toEqual({
      direction: "down",
      text: "Down one level since Take 2",
    });
    expect(changeText(1, 4, "Take 2").text).toBe(
      "Up three levels since Take 2",
    );
    expect(changeText(5, 2, "Take 2").text).toBe(
      "Down three levels since Take 2",
    );
  });
});

describe("fixNote", () => {
  it("is back again when half of the shorter title's words come back", () => {
    expect(fixNote("Slow down at the end", ["Slow down"])).toBe("back");
    expect(fixNote("slow DOWN", ["Slow down at the end"])).toBe("back");
    expect(fixNote("Cut the filler words", ["Cut filler"])).toBe("back");
    expect(fixNote("End on the ask", ["Slow down", "Cut filler"])).toBe("new");
    expect(fixNote("Slow your opening", ["Open slowly now"])).toBe("new");
  });
  it("is new when there were no fixes before", () => {
    expect(fixNote("Slow down", [])).toBe("new");
  });
});
