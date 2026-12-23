import { describe, expect, it } from "vitest";
import { sessionRules } from "./prompt";

describe("sessionRules", () => {
  const drill = { prompt: "Say something.", goal: "Land on the minute." };

  it("keeps time out of an untimed session", () => {
    expect(sessionRules(drill)[0]).toContain(
      "no script, audience or time limit",
    );
  });

  it("asks a timed one to be held to its time", () => {
    const rules = sessionRules({ ...drill, timeLimitSec: 60 }).join(" ");
    expect(rules).toContain("60 seconds");
    expect(rules).not.toContain("or time limit");
  });
});
