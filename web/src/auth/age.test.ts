// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  ageStanding,
  isOldEnough,
  parseBirthDate,
  UNDERAGE_MESSAGE,
} from "./age";

const born = (birthDate: string, today: string, minAge?: number) =>
  isOldEnough(new Date(birthDate), new Date(today), minAge);

describe("isOldEnough", () => {
  it("18th birthday today is old enough", () => {
    expect(born("2008-12-02", "2026-12-02")).toBe(true);
  });

  it("18th birthday tomorrow is not", () => {
    expect(born("2008-12-03", "2026-12-02")).toBe(false);
  });

  it("says the same age as it enforces", () => {
    expect(UNDERAGE_MESSAGE).toBe("Spark is for people 18 and older.");
  });

  it("leap-day birthday", () => {
    expect(born("2008-02-29", "2026-02-28")).toBe(false);
    expect(born("2008-02-29", "2026-03-01")).toBe(true);
  });

  it("takes another minimum age", () => {
    expect(born("2006-01-01", "2026-12-02", 21)).toBe(false);
  });

  it("is false for an invalid date", () => {
    expect(born("nonsense", "2026-12-02")).toBe(false);
  });
});

describe("parseBirthDate", () => {
  const today = new Date("2026-12-02T15:00:00Z");

  it("reads a YYYY-MM-DD date as UTC midnight", () => {
    expect(parseBirthDate("2000-02-29", today)).toEqual(
      new Date("2000-02-29T00:00:00Z"),
    );
  });

  it.each([
    undefined,
    null,
    20000101,
    "",
    "2001-02-29",
    "2000-1-1",
    "01/01/2000",
    "2000-01-01T00:00:00Z",
    "1899-12-31",
    "2026-12-03",
  ])("rejects %j", (value) => {
    expect(parseBirthDate(value, today)).toBeNull();
  });
});

describe("ageStanding", () => {
  const today = new Date("2026-12-02T15:00:00Z");

  it.each([
    [null, "unchecked"],
    [undefined, "unchecked"],
    ["", "unchecked"],
    ["2008-12-02", "allowed"],
    ["2008-12-03", "refused"],
    // Whatever can't be read as a birth date lets nobody in.
    ["nonsense", "refused"],
    ["2030-01-01", "refused"],
  ])("a stored birth date of %j is %s", (stored, standing) => {
    expect(ageStanding(stored, today)).toBe(standing);
  });
});
