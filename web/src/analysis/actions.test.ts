// @vitest-environment node
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { start } from "workflow/api";
import { captureConsole } from "@/auth/console-testing";
import { cookieFrom, post, signUpBody, testAuth } from "@/auth/testing";
import type { Db } from "@/db/client";
import { analyses, user } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { requestAnalysis } from "./actions";
import { addTake } from "./pipeline-testing";

const request = vi.hoisted(() => ({
  cookie: "",
  auth: undefined as unknown,
  db: undefined as unknown,
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ cookie: request.cookie }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("workflow/api", () => ({ start: vi.fn() }));
vi.mock("@/auth/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/auth/auth")>()),
  getAuth: () => request.auth,
}));
vi.mock("@/db/client", () => ({ getDb: () => request.db }));

describe("requestAnalysis", () => {
  let db: Db;
  let takeId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const auth = testAuth(db);
    Object.assign(request, { auth, db });
    const response = await auth.handler(post("/sign-up/email", signUpBody()));
    request.cookie = cookieFrom(response.headers);
    const [me] = await db.select().from(user);
    takeId = (await addTake(db, me!.id)).take.id;
    vi.stubEnv("ANALYSIS_ENABLED", "true");
    vi.mocked(start).mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("starts the analysis of a take saved without one", async () => {
    expect(await requestAnalysis(takeId)).toEqual({ status: "started" });
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("retries one that failed", async () => {
    await requestAnalysis(takeId);
    await db.update(analyses).set({ status: "failed" });

    expect(await requestAnalysis(takeId)).toEqual({ status: "started" });
    expect(start).toHaveBeenCalledTimes(2);
    expect(await requestAnalysis(takeId)).toEqual({ status: "not-retryable" });
  });

  it("asks a signed-out visitor to sign in", async () => {
    request.cookie = "";

    expect(await requestAnalysis(takeId)).toEqual({ status: "signed-out" });
    expect(start).not.toHaveBeenCalled();
  });

  it("says when analysis is off", async () => {
    vi.stubEnv("ANALYSIS_ENABLED", "");

    expect(await requestAnalysis(takeId)).toEqual({ status: "disabled" });
  });

  it.each([undefined, 5, "nonsense"])("finds no take %j", async (id) => {
    expect(await requestAnalysis(id as never)).toEqual({ status: "not-found" });
  });

  it("reports a database failure without its query", async () => {
    await db.execute(sql`alter table "analyses" rename to "gone"`);
    const output = captureConsole();

    expect(await requestAnalysis(takeId)).toEqual({ status: "failed" });
    expect(output()).not.toContain("rivers");
  });
});
