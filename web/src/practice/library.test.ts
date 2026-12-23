import { describe, expect, it } from "vitest";
import { FOCUS_HINTS } from "@/profile/profile";
import { PRACTICE_MAX_MS } from "@/recording/limits";
import { findPrompt, LIBRARY } from "./library";

describe("the practice library", () => {
  it("has ids that are unique, and found by them", () => {
    const ids = LIBRARY.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(findPrompt(ids[0]!)).toBe(LIBRARY[0]);
    expect(findPrompt("no-such-prompt")).toBeNull();
    expect(findPrompt("__proto__")).toBeNull();
  });

  it("gives impromptu 15 seconds to prepare and 60 to speak", () => {
    for (const e of LIBRARY.filter((e) => e.format === "impromptu")) {
      expect([e.prepSec, e.speakSec]).toEqual([15, 60]);
    }
  });

  it("gives prepared topics a minute to prepare and 60 to 90 to speak", () => {
    for (const e of LIBRARY.filter((e) => e.format === "prepared")) {
      expect(e.prepSec).toBe(60);
      expect(e.speakSec).toBeGreaterThanOrEqual(60);
      expect(e.speakSec).toBeLessThanOrEqual(90);
    }
  });

  it("has several drills for every area that can be a focus", () => {
    for (const area of Object.keys(FOCUS_HINTS)) {
      const drills = LIBRARY.filter(
        (e) => e.format === "drill" && e.area === area,
      );
      expect(drills.length, area).toBeGreaterThanOrEqual(2);
    }
  });

  it("asks for long enough to count, and never more than may be saved", () => {
    for (const e of LIBRARY) {
      expect(e.speakSec).toBeGreaterThanOrEqual(45);
      expect(e.speakSec * 1000).toBeLessThan(PRACTICE_MAX_MS);
    }
  });
});
