// @vitest-environment node
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/auth/session";
import { recordConsent } from "@/consent/repo";
import type { Db } from "@/db/client";
import { takes, talks } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { seedUsers } from "@/takes/testing";
import TalkPage from "./page";

const request = vi.hoisted(() => ({ db: undefined as unknown }));

vi.mock("@/db/client", () => ({ getDb: () => request.db }));
vi.mock("@/auth/session", () => ({ requireUser: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not-found");
  },
}));

const open = (id: string) =>
  TalkPage({
    params: Promise.resolve({ id }),
    searchParams: Promise.resolve({}),
  } as never) as Promise<ReactElement>;

describe("talk page", () => {
  let db: Db;

  async function talkFor(userId: string) {
    const [talk] = await db
      .insert(talks)
      .values({ userId, title: "Mine" })
      .returning();
    await db.insert(takes).values({
      userId,
      talkId: talk!.id,
      kind: "talk",
      blobPathname: `users/${userId}/takes/${talk!.id}.webm`,
      mimeType: "audio/webm",
      durationMs: 1000,
    });
    return talk!.id;
  }

  beforeEach(async () => {
    db = await createTestDb();
    request.db = db;
    await seedUsers(db, "me", "other");
    vi.mocked(requireUser)
      .mockReset()
      .mockResolvedValue({ id: "me", name: "me", email: "me@example.test" });
  });

  it("requires a signed-in user", async () => {
    vi.mocked(requireUser).mockRejectedValue(new Error("redirect:/sign-in"));

    await expect(open(await talkFor("me"))).rejects.toThrow(
      "redirect:/sign-in",
    );
  });

  it("says whether the account has agreed to the terms", async () => {
    const id = await talkFor("me");
    expect((await open(id)).props).toMatchObject({ consented: false });

    await recordConsent(db, "me", new Date());

    expect((await open(id)).props).toMatchObject({ consented: true });
  });

  it("gives the browser no storage paths", async () => {
    const page = await open(await talkFor("me"));
    const props = JSON.stringify(page.props);

    expect(page.props).toMatchObject({ talk: { title: "Mine" } });
    expect((page.props as { takes: object[] }).takes).toHaveLength(1);
    expect(props).not.toMatch(/blob|users\/|\.webm/i);
  });

  it("passes on how the talk went, without analyses while they are off", async () => {
    const id = await talkFor("me");
    await db.update(talks).set({ wrapUpRating: "same", wrapUpNote: "Fine." });

    expect((await open(id)).props).toMatchObject({
      wrapUp: { rating: "same", note: "Fine.", progression: null },
    });
  });

  it.each([
    ["another user's talk", () => talkFor("other")],
    ["an unknown talk", async () => "99999999-9999-4999-8999-999999999999"],
    ["a malformed id", async () => "nope"],
  ])("is not found for %s", async (_name, id) => {
    await expect(open(await id())).rejects.toThrow("not-found");
  });
});

describe("talk page and analysis", () => {
  let db: Db;
  let talkId: string;

  beforeEach(async () => {
    db = await createTestDb();
    request.db = db;
    await seedUsers(db, "me");
    vi.mocked(requireUser)
      .mockReset()
      .mockResolvedValue({ id: "me", name: "me", email: "me@example.test" });
    const [talk] = await db
      .insert(talks)
      .values({ userId: "me", title: "Mine" })
      .returning();
    talkId = talk!.id;
    await db.insert(takes).values({
      userId: "me",
      talkId,
      kind: "talk",
      blobPathname: `users/me/takes/${talkId}.webm`,
      mimeType: "audio/webm",
      durationMs: 1000,
    });
  });

  afterEach(() => vi.unstubAllEnvs());

  it("tells the browser nothing about analysis while it is off", async () => {
    vi.stubEnv("ANALYSIS_ENABLED", "");

    expect(JSON.stringify((await open(talkId)).props)).not.toMatch(/analysis/i);
  });

  it("says which takes have none when it is on", async () => {
    vi.stubEnv("ANALYSIS_ENABLED", "true");

    expect((await open(talkId)).props).toMatchObject({
      analysis: { used: false },
      takes: [{ analysis: null }],
    });
  });
});
