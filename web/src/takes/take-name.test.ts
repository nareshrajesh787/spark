// @vitest-environment node
import { describe, expect, it } from "vitest";
import { takeNames } from "./take-name";

describe("takeNames", () => {
  it("numbers talk takes and practice answers apart", () => {
    const talk = {};
    const answer = { practice: true };

    expect(takeNames([answer, talk, answer, talk])).toEqual([
      "Practice answer",
      "Baseline",
      "Practice answer 2",
      "Take 2",
    ]);
  });
});
