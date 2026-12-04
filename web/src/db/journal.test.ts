// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const journal = fileURLToPath(
  new URL("../../drizzle/meta/_journal.json", import.meta.url),
);

describe("the migration journal", () => {
  // Drizzle applies a migration only if it is newer than the last one applied,
  // so one dated earlier, as after a merge, would be skipped without a word.
  it("dates every migration after the one before it", () => {
    const { entries } = JSON.parse(readFileSync(journal, "utf8")) as {
      entries: { tag: string; when: number }[];
    };

    const outOfOrder = entries.filter(
      (entry, index) => index > 0 && !(entry.when > entries[index - 1]!.when),
    );

    expect(entries.length).toBeGreaterThan(1);
    expect(outOfOrder.map((entry) => entry.tag)).toEqual([]);
  });
});
