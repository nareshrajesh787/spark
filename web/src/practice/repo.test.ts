// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAccount } from "@/account/delete-account";
import { getProgression } from "@/analysis/repo";
import type { Db } from "@/db/client";
import { analyses, takes, talks, uploadGrants } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { loadDashboard } from "@/dashboard/repo";
import { takePathname } from "@/takes/paths";
import { createTake, InvalidTakeError, listTakes } from "@/takes/repo";
import {
  fakeBlobStore,
  grantUpload,
  seedUsers,
  takeInput,
} from "@/takes/testing";
import { listSessions } from "./repo";

const store = vi.hoisted(() => ({ current: undefined as unknown }));
vi.mock("@vercel/blob", async (original) => {
  const actual = await original<typeof import("@vercel/blob")>();
  const fake = () => store.current as ReturnType<typeof fakeBlobStore>;
  return {
    ...actual,
    head: (path: string) => fake().head(path),
    del: (path: string | string[]) => fake().del(path),
    list: (options: object) => fake().list(options),
  };
});

describe("practice sessions", () => {
  let db: Db;
  let blobs: ReturnType<typeof fakeBlobStore>;

  beforeEach(async () => {
    db = await createTestDb();
    await seedUsers(db, "me", "other");
    blobs = fakeBlobStore();
    store.current = blobs;
  });

  let saved = 0;
  const save = async (change: object = {}) => {
    // Each its own recording: a refused one keeps its upload's grant.
    const takeId = `11111111-1111-4111-8111-${String(saved++).padStart(12, "0")}`;
    const input = takeInput("me", {
      takeId,
      blobPathname: takePathname("me", takeId, "audio/webm"),
      ...change,
    });
    blobs.put(input.blobPathname);
    await grantUpload(db, "me", { pathname: input.blobPathname });
    return createTake(db, "me", input);
  };

  it("saves a session with its prompt, counted against storage", async () => {
    const take = await save({ promptId: "impromptu-rule" });

    expect(take).toMatchObject({ talkId: null, promptId: "impromptu-rule" });
    const [grant] = await db.select().from(uploadGrants);
    expect(grant!.state).toBe("stored");
    expect(await listSessions(db, "me")).toMatchObject([
      { id: take.id, promptId: "impromptu-rule", analysis: null },
    ]);
    expect(await listSessions(db, "other")).toEqual([]);
  });

  it("refuses a prompt that isn't in the library, or none", async () => {
    await expect(save({ promptId: "made-up" })).rejects.toThrow(
      InvalidTakeError,
    );
    await expect(save({ promptId: undefined })).rejects.toThrow(
      InvalidTakeError,
    );
  });

  it("refuses a prompt on anything but a session", async () => {
    const [talk] = await db
      .insert(talks)
      .values({ userId: "me", title: "T" })
      .returning();
    for (const kind of ["talk", "practice"]) {
      await expect(
        save({ kind, talkId: talk!.id, promptId: "impromptu-rule" }),
      ).rejects.toThrow(InvalidTakeError);
    }
  });

  it("is no talk's take, and no talk on the dashboard", async () => {
    const [talk] = await db
      .insert(talks)
      .values({ userId: "me", title: "T" })
      .returning();
    await save();

    expect(await listTakes(db, "me", talk!.id)).toEqual([]);
    expect(await getProgression(db, "me", talk!.id)).toBeNull();
    const home = await loadDashboard(db, "me");
    expect(home.talks).toMatchObject([{ id: talk!.id, takeCount: 0 }]);
    expect(home.recent).toEqual([]);
  });

  it("goes with the account, analysis and audio too", async () => {
    const take = await save();
    await db.insert(analyses).values({
      takeId: take.id,
      userId: "me",
      talk: {
        type: "custom",
        title: "",
        description: "",
        audience: "",
        script: "",
        goals: [],
        timeLimitMinSec: null,
        timeLimitMaxSec: null,
        talkDate: null,
      },
    });

    await deleteAccount(db, "me");

    expect(await db.select().from(takes)).toEqual([]);
    expect(await db.select().from(analyses)).toEqual([]);
    expect(blobs.blobs.size).toBe(0);
  });
});
