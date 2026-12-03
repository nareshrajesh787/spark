// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/auth/session";
import type { Db } from "@/db/client";
import { talks } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { seedUsers } from "@/takes/testing";
import DashboardPage from "./page";

const request = vi.hoisted(() => ({ db: undefined as unknown }));

vi.mock("@/db/client", () => ({ getDb: () => request.db }));
vi.mock("@/auth/session", () => ({ requireUser: vi.fn() }));

describe("dashboard page", () => {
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

    await expect(DashboardPage()).rejects.toThrow("redirect:/sign-in");
  });

  it("has the phone's list and the desktop dashboard, each hidden at the other width", async () => {
    await db.insert(talks).values({ userId: "me", title: "My talk" });

    const html = renderToStaticMarkup(await DashboardPage());

    expect(html).toMatch(/class="[^"]*\blg:hidden\b[^"]*"/);
    expect(html).toMatch(/class="[^"]*\bmax-lg:hidden\b[^"]*"/);
    expect(html).toContain("Your talks");
    expect(html).toContain("Last 7 days");
  });

  it("shows only the user's talks, in one main", async () => {
    await db.insert(talks).values({ userId: "me", title: "My talk" });
    await db.insert(talks).values({ userId: "other", title: "Not mine" });

    const html = renderToStaticMarkup(await DashboardPage());

    expect(html).toContain("My talk");
    expect(html).not.toContain("Not mine");
    expect(html.match(/<main/g)).toHaveLength(1);
  });
});
