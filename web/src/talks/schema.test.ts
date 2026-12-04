// @vitest-environment node
import { describe, expect, it } from "vitest";
import { talkInputSchema } from "./schema";

describe("talkInputSchema", () => {
  it("requires a title", () => {
    expect(talkInputSchema.safeParse({ title: "" }).success).toBe(false);
    expect(talkInputSchema.safeParse({ title: "   " }).success).toBe(false);
    expect(talkInputSchema.safeParse({}).success).toBe(false);
  });

  it("limits the title to 120 characters", () => {
    expect(talkInputSchema.safeParse({ title: "x".repeat(120) }).success).toBe(
      true,
    );
    expect(talkInputSchema.safeParse({ title: "x".repeat(121) }).success).toBe(
      false,
    );
  });

  it("fills defaults when only a title is given", () => {
    expect(talkInputSchema.parse({ title: "x" })).toEqual({
      title: "x",
      description: "",
      type: "presentation",
      audience: "",
      script: "",
      goals: [],
      timeLimitMinSec: null,
      timeLimitMaxSec: null,
      talkDate: null,
      hasQa: true,
    });
  });

  it("rejects max time limit below min", () => {
    const result = talkInputSchema.safeParse({
      title: "x",
      timeLimitMinSec: 300,
      timeLimitMaxSec: 240,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["timeLimitMaxSec"]);
  });

  it("accepts equal or one-sided time limits", () => {
    for (const limits of [
      { timeLimitMinSec: 300, timeLimitMaxSec: 300 },
      { timeLimitMinSec: 300 },
      { timeLimitMaxSec: 240 },
    ]) {
      expect(talkInputSchema.safeParse({ title: "x", ...limits }).success).toBe(
        true,
      );
    }
  });

  it("rejects time limits that are not positive 32-bit integers", () => {
    for (const bad of [0, -1, 1.5, 2 ** 31]) {
      expect(
        talkInputSchema.safeParse({ title: "x", timeLimitMaxSec: bad }).success,
      ).toBe(false);
    }
  });

  it("defaults hasQa from type", () => {
    const hasQa = (input: object) =>
      talkInputSchema.parse({ title: "x", ...input }).hasQa;

    expect(hasQa({ type: "presentation" })).toBe(true);
    expect(hasQa({ type: "pitch" })).toBe(true);
    expect(hasQa({ type: "interview" })).toBe(true);
    expect(hasQa({ type: "competition" })).toBe(false);
    expect(hasQa({ type: "toast" })).toBe(false);
    expect(hasQa({ type: "custom" })).toBe(false);
    expect(hasQa({ type: "pitch", hasQa: false })).toBe(false);
    expect(hasQa({ type: "custom", hasQa: true })).toBe(true);
  });

  it("accepts a past talk date", () => {
    expect(
      talkInputSchema.parse({ title: "x", talkDate: "2020-01-15" }).talkDate,
    ).toBe("2020-01-15");
  });

  it("rejects a talk date that is not a real calendar date", () => {
    for (const bad of ["2026-02-30", "next week", ""]) {
      expect(
        talkInputSchema.safeParse({ title: "x", talkDate: bad }).success,
      ).toBe(false);
    }
  });

  it.each([
    ["description", 2000],
    ["audience", 500],
    ["script", 50_000],
  ])("caps %s at %i characters", (field, max) => {
    const parses = (length: number) =>
      talkInputSchema.safeParse({ title: "x", [field]: "a".repeat(length) })
        .success;

    expect(parses(max)).toBe(true);
    expect(parses(max + 1)).toBe(false);
  });

  it("caps goals at 20 items of 200 characters each", () => {
    const parses = (goals: string[]) =>
      talkInputSchema.safeParse({ title: "x", goals }).success;

    expect(parses(Array<string>(20).fill("a".repeat(200)))).toBe(true);
    expect(parses(Array<string>(21).fill("a"))).toBe(false);
    expect(parses(["a".repeat(201)])).toBe(false);
  });

  it("rejects a talk date before 1900-01-01", () => {
    const parses = (talkDate: string) =>
      talkInputSchema.safeParse({ title: "x", talkDate }).success;

    expect(parses("1900-01-01")).toBe(true);
    expect(parses("1899-12-31")).toBe(false);
    expect(parses("0000-01-01")).toBe(false);
  });

  it.each(["title", "description", "audience", "script", "goals"])(
    "rejects NUL characters in %s",
    (field) => {
      const value = "a\u0000b";
      const result = talkInputSchema.safeParse({
        title: "x",
        [field]: field === "goals" ? [value] : value,
      });

      expect(result.success).toBe(false);
    },
  );
});
