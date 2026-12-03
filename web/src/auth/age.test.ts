// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isOldEnough, parseBirthDate } from "./age";

const born = (birthDate: string, today: string, minAge?: number) =>
  isOldEnough(new Date(birthDate), new Date(today), minAge);

describe("isOldEnough", () => {
  it("13th birthday today is old enough", () => {
    expect(born("2013-12-02", "2026-12-02")).toBe(true);
  });

  it("one day short is not", () => {
    expect(born("2013-12-03", "2026-12-02")).toBe(false);
  });

  it("leap-day birthday", () => {
    expect(born("2012-02-29", "2025-02-28")).toBe(false);
    expect(born("2012-02-29", "2025-03-01")).toBe(true);
  });

  it("takes another minimum age", () => {
    expect(born("2010-01-01", "2026-12-02", 18)).toBe(false);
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
