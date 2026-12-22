// @vitest-environment node
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAccount } from "@/account/delete-account";
import * as limits from "@/analysis/limits";
import { addTake } from "@/analysis/pipeline-testing";
import { ProviderError } from "@/analysis/providers/errors";
import { fakeModel, type FakeModel } from "@/analysis/providers/fake";
import { findQuestions } from "@/analysis/questions-repo";
import { captureConsole } from "@/auth/console-testing";
import {
  BASE_URL,
  cookieFrom,
  post,
  signUpBody,
  testAuth,
} from "@/auth/testing";
import type { Db } from "@/db/client";
import { analysisCharges, predictedQuestions, talks } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { deleteTalk } from "@/talks/repo";
import { POST } from "./route";

const app = vi.hoisted(() => ({
  auth: undefined as unknown,
  db: undefined as unknown,
  model: undefined as unknown,
}));

vi.mock("@/auth/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/auth/auth")>()),
  getAuth: () => app.auth,
}));
vi.mock("@/db/client", () => ({ getDb: () => app.db }));
vi.mock("@/analysis/providers/gemini", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/analysis/providers/gemini")>()),
  geminiFromEnv: () => app.model,
}));
vi.mock("@vercel/blob", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vercel/blob")>()),
  del: vi.fn(),
  list: vi.fn(async () => ({ blobs: [], hasMore: false })),
}));

const reply = (label: string) => ({
  questions: Array.from({ length: 5 }, (_, i) => ({
    question: `${label} ${i}?`,
    why: "They will wonder.",
    difficulty: "pointed",
  })),
});

describe("/api/talks/[id]/questions", () => {
  let db: Db;
  let owner: { id: string; cookie: string };
  let stranger: { id: string; cookie: string };
  let talkId: string;
  let model: FakeModel;

  type Sent = { cookie?: string; origin?: string | null };

  const ask = (
    id = talkId,
    { cookie = owner.cookie, origin = BASE_URL }: Sent = {},
  ) =>
    POST(
      new Request(`${BASE_URL}/api/talks/${id}/questions`, {
        method: "POST",
        headers: { ...(cookie && { cookie }), ...(origin && { origin }) },
      }),
      { params: Promise.resolve({ id }) },
    );

  const charged = () => db.select().from(analysisCharges);
  const stored = () => db.select().from(predictedQuestions);
  const useModel = (...replies: unknown[]) => {
    model = fakeModel(replies);
    app.model = model;
  };

  beforeEach(async () => {
    vi.stubEnv("ANALYSIS_ENABLED", "true");
    vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
    vi.stubEnv("ANALYSIS_MONTHLY_CAP_USD", "5");
    vi.stubEnv("GEMINI_MODEL", "");
    db = await createTestDb();
    const auth = testAuth(db);
    model = fakeModel();
    Object.assign(app, { auth, db, model });
    const signUp = async (email: string) => {
      const response = await auth.handler(
        post("/sign-up/email", signUpBody({ email })),
      );
      const { user: created } = await response.json();
      return { id: created.id as string, cookie: cookieFrom(response.headers) };
    };
    owner = await signUp("owner@example.test");
    stranger = await signUp("stranger@example.test");
    talkId = (await addTake(db, owner.id)).talk.id;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("returns five questions, stores them and settles the billed cost", async () => {
    const response = await ask();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const { questions } = await response.json();
    expect(questions).toHaveLength(5);
    expect(await findQuestions(db, owner.id, talkId)).toEqual(questions);
    expect(await findQuestions(db, stranger.id, talkId)).toEqual([]);

    const [charge] = await charged();
    expect(charge).toMatchObject({
      kind: "questions",
      userId: owner.id,
      settled: true,
    });
    expect(charge!.spentUsd).toBeCloseTo((100 * 4 + 50 * 20) / 1e6, 10);
    expect(charge!.reservedUsd).toBeGreaterThan(charge!.spentUsd);
  });

  it("replaces the stored set on the next press", async () => {
    useModel(reply("First"), reply("Second"));
    await ask();
    await ask();

    expect(await stored()).toHaveLength(1);
    expect((await findQuestions(db, owner.id, talkId))[0]!.question).toBe(
      "Second 0?",
    );
  });

  it.each([
    ["no audience", { audience: " " }],
    ["no script or description", { script: "", description: "" }],
  ])("refuses a talk with %s, calling nothing", async (_name, change) => {
    await db.update(talks).set(change).where(eq(talks.id, talkId));

    expect((await ask()).status).toBe(409);
    expect(model.requests).toEqual([]);
    expect(await charged()).toEqual([]);
  });

  it.each([
    ["another user", () => ({ cookie: stranger.cookie }), 404],
    ["no session", () => ({ cookie: "" }), 401],
    ["another origin", () => ({ origin: "https://evil.example" }), 403],
    ["no origin", () => ({ origin: null }), 403],
  ])("refuses %s", async (_name, sent, status) => {
    expect((await ask(talkId, sent())).status).toBe(status);
    expect(model.requests).toEqual([]);
    expect(await charged()).toEqual([]);
  });

  it("does not know a malformed id", async () => {
    expect((await ask("nope")).status).toBe(404);
  });

  it("is absent while analysis is off", async () => {
    vi.stubEnv("ANALYSIS_ENABLED", "");

    expect((await ask()).status).toBe(404);
    expect(model.requests).toEqual([]);
  });

  it("allows five a day, then says when to come back", async () => {
    for (let i = 0; i < 5; i++) expect((await ask()).status).toBe(200);
    const refused = await ask();

    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({
      code: "questions-daily-limit",
      retryAfter: expect.any(String),
    });
    expect(model.requests).toHaveLength(5);
  });

  it("stops at the monthly cap", async () => {
    vi.stubEnv("ANALYSIS_MONTHLY_CAP_USD", "0");
    const refused = await ask();

    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({ code: "monthly-cap" });
    expect(model.requests).toEqual([]);
  });

  it("settles what an unusable reply cost, keeping the old set", async () => {
    useModel(reply("First"), { questions: [] });
    await ask();
    captureConsole();

    expect((await ask()).status).toBe(502);
    const charges = await charged();
    expect(charges).toHaveLength(2);
    expect(charges.every((charge) => charge.settled)).toBe(true);
    expect((await findQuestions(db, owner.id, talkId))[0]!.question).toBe(
      "First 0?",
    );
  });

  it("charges the whole reservation when the cost is unknown", async () => {
    useModel(new ProviderError("gemini", "network", true));
    const logged = captureConsole();

    expect((await ask()).status).toBe(502);
    const [charge] = await charged();
    expect(charge).toMatchObject({ settled: true });
    expect(charge!.spentUsd).toBe(charge!.reservedUsd);
    expect(logged()).toContain("Predicting questions failed");
    expect(logged()).not.toMatch(/secret script|Classmates/);
  });

  it("charges nothing when the provider refused the request", async () => {
    useModel(new ProviderError("gemini", "http", true, 429));
    captureConsole();

    expect((await ask()).status).toBe(502);
    expect((await charged())[0]).toMatchObject({ settled: true, spentUsd: 0 });
  });

  it.each([
    ["succeeds", () => [reply("Kept")], 200],
    ["fails", () => [new ProviderError("gemini", "network", true)], 502],
  ])(
    "still answers when settling fails after a call that %s",
    async (_name, replies, status) => {
      useModel(...replies());
      vi.spyOn(limits, "settleCall").mockRejectedValue(
        new Error("secret script"),
      );
      const logged = captureConsole();

      expect((await ask()).status).toBe(status);
      expect(logged()).toContain("Settling a questions charge failed");
      expect(logged()).not.toContain("secret script");
    },
  );

  it("goes with the talk", async () => {
    await ask();
    await deleteTalk(db, owner.id, talkId);

    expect(await stored()).toEqual([]);
  });

  it("goes with the account", async () => {
    await ask();
    await deleteAccount(db, owner.id);

    expect(await stored()).toEqual([]);
  });

  it("saves nothing for a talk deleted while the model was thinking", async () => {
    const { generate } = model;
    model.generate = async (req) => {
      await deleteTalk(db, owner.id, talkId);
      return generate(req);
    };

    expect((await ask()).status).toBe(404);
    expect(await stored()).toEqual([]);
    expect((await charged())[0]!.settled).toBe(true);
  });
});
