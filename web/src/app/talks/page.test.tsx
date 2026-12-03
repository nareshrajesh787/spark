// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/auth/session";
import type { Db } from "@/db/client";
import { talks } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { seedUsers } from "@/takes/testing";
import TalksPage from "./page";

const request = vi.hoisted(() => ({ db: undefined as unknown }));

vi.mock("@/db/client", () => ({ getDb: () => request.db }));
vi.mock("@/auth/session", () => ({ requireUser: vi.fn() }));

const show = async () => renderToStaticMarkup(await TalksPage());

describe("talks page", () => {
  let db: Db;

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

    await expect(TalksPage()).rejects.toThrow("redirect:/sign-in");
  });

  it("invites a first talk when there are none", async () => {
    const html = await show();

    expect(html).toContain("Add your first talk");
    expect(html).toContain('href="/talks/new"');
    expect(html).toContain('href="/settings"');
  });

  it("lists only the user's talks, newest first, each linked", async () => {
    const [older] = await db
      .insert(talks)
      .values({
        userId: "me",
        title: "Older talk",
        createdAt: new Date("2026-11-01T00:00:00Z"),
        talkDate: "2026-12-11",
        script: "secret-script",
      })
      .returning();
    await db.insert(talks).values({ userId: "me", title: "Newer talk" });
    await db.insert(talks).values({ userId: "other", title: "Not mine" });

    const html = await show();

    expect(html.indexOf("Newer talk")).toBeLessThan(html.indexOf("Older talk"));
    expect(html).toContain(`href="/talks/${older!.id}"`);
    expect(html).toContain("Dec 11, 2026");
    expect(html).not.toContain("Not mine");
    expect(html).not.toContain("secret-script");
    expect(html).not.toContain("Add your first talk");
  });

  it("has the table for wide screens beside the phone's list, in one main", async () => {
    await db.insert(talks).values({ userId: "me", title: "My talk" });

    const html = await show();

    expect(html).toContain("<table");
    expect(html).toMatch(/class="[^"]*\blg:hidden\b[^"]*"/);
    expect(html).toMatch(/class="[^"]*\bmax-lg:hidden\b[^"]*"/);
    expect(html.match(/<main/g)).toHaveLength(1);
  });
});
