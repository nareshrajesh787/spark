// @vitest-environment node
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/auth/session";
import type { Db } from "@/db/client";
import { talks } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { seedUsers } from "@/takes/testing";
import EditTalkPage from "./page";

const request = vi.hoisted(() => ({ db: undefined as unknown }));

vi.mock("@/db/client", () => ({ getDb: () => request.db }));
vi.mock("@/auth/session", () => ({ requireUser: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  notFound: () => {
    throw new Error("not-found");
  },
}));

const open = (id: string) =>
  EditTalkPage({
    params: Promise.resolve({ id }),
    searchParams: Promise.resolve({}),
  } as never) as Promise<ReactElement>;

describe("edit talk page", () => {
  let db: Db;

  async function talkFor(userId: string) {
    const [talk] = await db
      .insert(talks)
      .values({ userId, title: "Mine", script: "secret-script" })
      .returning();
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

  it("fills the form with the owner's talk, without its script", async () => {
    const page = JSON.stringify((await open(await talkFor("me"))).props);

    expect(page).toContain("Mine");
    expect(page).not.toContain("secret-script");
  });

  it.each([
    ["another user's talk", () => talkFor("other")],
    ["a malformed id", async () => "nope"],
  ])("is not found for %s", async (_name, id) => {
    await expect(open(await id())).rejects.toThrow("not-found");
  });
});
