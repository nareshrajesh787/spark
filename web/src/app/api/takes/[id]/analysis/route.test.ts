// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BASE_URL,
  cookieFrom,
  post,
  signUpBody,
  testAuth,
} from "@/auth/testing";
import type { Db } from "@/db/client";
import { analyses } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { addTake } from "@/analysis/pipeline-testing";
import { eq } from "drizzle-orm";
import { GET } from "./route";

const app = vi.hoisted(() => ({
  auth: undefined as unknown,
  db: undefined as unknown,
}));

vi.mock("@/auth/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/auth/auth")>()),
  getAuth: () => app.auth,
}));
vi.mock("@/db/client", () => ({ getDb: () => app.db }));

describe("GET /api/takes/[id]/analysis", () => {
  let db: Db;
  let owner: { id: string; cookie: string };
  let stranger: { id: string; cookie: string };
  let takeId: string;

  const get = (id: string, cookie?: string) =>
    GET(
      new Request(`${BASE_URL}/api/takes/${id}/analysis`, {
        headers: cookie ? { cookie } : {},
      }),
      { params: Promise.resolve({ id }) },
    );

  const analyse = () =>
    db.insert(analyses).values({
      takeId,
      userId: owner.id,
      status: "measuring",
      providerJobId: "job-secret",
      costUsd: 0.123,
      talk: {
        type: "pitch",
        title: "Rivers",
        description: "",
        audience: "",
        script: "",
        goals: [],
        timeLimitMinSec: null,
        timeLimitMaxSec: null,
        talkDate: null,
      },
      transcript: { words: [], language: "en", providerJobId: "job-secret" },
    });

  beforeEach(async () => {
    vi.stubEnv("ANALYSIS_ENABLED", "true");
    db = await createTestDb();
    const auth = testAuth(db);
    Object.assign(app, { auth, db });
    const signUp = async (email: string) => {
      const response = await auth.handler(
        post("/sign-up/email", signUpBody({ email })),
      );
      const { user: created } = await response.json();
      return { id: created.id as string, cookie: cookieFrom(response.headers) };
    };
    owner = await signUp("owner@example.test");
    stranger = await signUp("stranger@example.test");
    takeId = (await addTake(db, owner.id)).take.id;
  });

  afterEach(() => vi.unstubAllEnvs());

  it("gives the owner the analysis so far, uncached", async () => {
    await analyse();
    const response = await get(takeId, owner.cookie);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const text = await response.text();
    expect(JSON.parse(text).analysis).toMatchObject({
      takeId,
      status: "measuring",
      transcript: { language: "en" },
    });
    expect(text).not.toMatch(/job-secret|0\.123|users\/|blob/i);
  });

  it("says when the take has no analysis", async () => {
    const response = await get(takeId, owner.cookie);

    expect(await response.json()).toEqual({ analysis: null });
  });

  it("is unauthorized without a session", async () => {
    await analyse();

    expect((await get(takeId)).status).toBe(401);
  });

  it.each(["not-a-uuid", "99999999-9999-4999-8999-999999999999"])(
    "is not found for %s",
    async (id) => {
      expect((await get(id, owner.cookie)).status).toBe(404);
    },
  );

  it("hides another user's take and its analysis", async () => {
    await analyse();
    const response = await get(takeId, stranger.cookie);

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
  });

  it("shows nothing while analysis is switched off", async () => {
    await analyse();
    vi.stubEnv("ANALYSIS_ENABLED", "");

    expect((await get(takeId, owner.cookie)).status).toBe(404);
    // Still there for when it is switched back on.
    expect(
      await db.select().from(analyses).where(eq(analyses.takeId, takeId)),
    ).toHaveLength(1);
  });
});
