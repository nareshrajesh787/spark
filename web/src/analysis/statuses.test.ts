// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import { createTestDb } from "@/db/test-db";
import { addTake, fakeDeps, start } from "./pipeline-testing";
import { hasAnalyses, listAnalysisStatuses } from "./repo";
import { seedUsers } from "@/takes/testing";

describe("what a talk's page is told about analyses", () => {
  let db: Db;

  beforeEach(async () => {
    db = await createTestDb();
    await seedUsers(db, "me", "other");
  });

  it("gives each analysed take's status, to its owner only", async () => {
    const fakes = fakeDeps(db);
    const { talk, take } = await addTake(db, "me");
    await start(fakes, "me", take.id);

    expect(await listAnalysisStatuses(db, "me", talk.id)).toEqual(
      new Map([[take.id, "queued"]]),
    );
    expect(await listAnalysisStatuses(db, "other", talk.id)).toEqual(new Map());
    expect(await listAnalysisStatuses(db, "me", "nope")).toEqual(new Map());
  });

  it("knows whether an account has used analysis", async () => {
    const fakes = fakeDeps(db);
    const { take } = await addTake(db, "me");
    expect(await hasAnalyses(db, "me")).toBe(false);

    await start(fakes, "me", take.id);

    expect(await hasAnalyses(db, "me")).toBe(true);
    expect(await hasAnalyses(db, "other")).toBe(false);
  });
});
