// @vitest-environment node
import { get, head } from "@vercel/blob";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureConsole } from "@/auth/console-testing";
import {
  BASE_URL,
  cookieFrom,
  post,
  signUpBody,
  testAuth,
} from "@/auth/testing";
import type { Db } from "@/db/client";
import { takes, user } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { takePathname } from "@/takes/paths";
import { fakeBlobStore, TAKE_ID, type FakeBlobStore } from "@/takes/testing";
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
vi.mock("@vercel/blob", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vercel/blob")>()),
  head: vi.fn(),
  get: vi.fn(),
  del: vi.fn(),
}));

describe("GET /api/takes/[id]/audio", () => {
  let db: Db;
  let store: FakeBlobStore;
  let owner: { id: string; cookie: string };
  let stranger: { id: string; cookie: string };
  let path: string;

  beforeEach(async () => {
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
    path = takePathname(owner.id, TAKE_ID, "audio/mp4");
    await db.insert(takes).values({
      id: TAKE_ID,
      userId: owner.id,
      kind: "practice",
      blobPathname: path,
      mimeType: "audio/mp4",
      durationMs: 1000,
    });
    store = fakeBlobStore();
    store.put(path, "audio/mp4");
    vi.mocked(head)
      .mockReset()
      .mockImplementation(store.head as never);
    vi.mocked(get)
      .mockReset()
      .mockImplementation(store.get as never);
  });

  afterEach(() => vi.restoreAllMocks());

  const audio = (
    headers: Record<string, string> = {},
    { cookie = owner.cookie, id = TAKE_ID, method = "GET" } = {},
  ) =>
    GET(
      new Request(`${BASE_URL}/api/takes/${id}/audio`, {
        method,
        headers: { cookie, ...headers },
      }),
      { params: Promise.resolve({ id }) },
    );

  it("streams the owner's private blob", async () => {
    const response = await audio();

    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "content-type": "audio/mp4",
      "content-length": "10",
      "accept-ranges": "bytes",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    });
    expect(await response.text()).toBe("0123456789");
    expect(get).toHaveBeenCalledWith(
      path,
      expect.objectContaining({ access: "private" }),
    );
  });

  it("never exposes the blob's URL or pathname", async () => {
    const response = await audio({ range: "bytes=0-1" });

    const headers = JSON.stringify([...response.headers]);
    expect(headers).not.toContain("blob.vercel-storage.com");
    expect(headers).not.toContain(path);
  });

  it("returns 404 for another user's take audio", async () => {
    const response = await audio({}, { cookie: stranger.cookie });

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    expect(head).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });

  it.each(["33333333-3333-4333-8333-333333333333", "nope", "../x"])(
    "returns 404 for the unknown id %s",
    async (id) => {
      expect((await audio({}, { id })).status).toBe(404);
    },
  );

  it("answers 401 when signed out", async () => {
    const response = await audio({}, { cookie: "" });

    expect(response.status).toBe(401);
    expect(get).not.toHaveBeenCalled();
  });

  it("answers 401 before the age check", async () => {
    await db.update(user).set({ birthDate: null });

    expect((await audio()).status).toBe(401);
  });

  it("returns 404 for a row pointing outside its owner's prefix", async () => {
    const theirs = takePathname(stranger.id, TAKE_ID, "audio/mp4");
    store.put(theirs, "audio/mp4");
    await db.update(takes).set({ blobPathname: theirs });

    expect((await audio()).status).toBe(404);
    expect(get).not.toHaveBeenCalled();
  });

  it.each([{}, { range: "bytes=0-1" }] as Record<string, string>[])(
    "returns 404 when the blob is gone (%j)",
    async (headers) => {
      store.blobs.clear();

      expect((await audio(headers)).status).toBe(404);
    },
  );

  it.each([
    ["bytes=2-5", "bytes 2-5/10", "2345"],
    ["bytes=0-1", "bytes 0-1/10", "01"],
    ["bytes=7-", "bytes 7-9/10", "789"],
    ["bytes=-3", "bytes 7-9/10", "789"],
    ["bytes=-99", "bytes 0-9/10", "0123456789"],
    ["bytes=8-99", "bytes 8-9/10", "89"],
    ["bytes=0-", "bytes 0-9/10", "0123456789"],
  ])(
    "honours Range header with 206 and Content-Range: %s",
    async (range, contentRange, body) => {
      for (const honoursRange of [true, false]) {
        store.options.honoursRange = honoursRange;

        const response = await audio({ range });

        expect(response.status).toBe(206);
        expect(response.headers.get("content-range")).toBe(contentRange);
        expect(response.headers.get("content-length")).toBe(
          String(body.length),
        );
        expect(response.headers.get("content-type")).toBe("audio/mp4");
        expect(await response.text()).toBe(body);
      }
    },
  );

  it("asks the store for only the requested bytes", async () => {
    await audio({ range: "bytes=2-5" });

    const [, options] = vi.mocked(get).mock.calls[0]!;
    expect(new Headers(options.headers).get("range")).toBe("bytes=2-5");
  });

  it.each(["bytes=10-", "bytes=50-60", "bytes=-0"])(
    "answers 416 to the unsatisfiable %s",
    async (range) => {
      const response = await audio({ range });

      expect(response.status).toBe(416);
      expect(response.headers.get("content-range")).toBe("bytes */10");
      expect(get).not.toHaveBeenCalled();
    },
  );

  it.each([
    "bytes=5-2",
    "bytes=-",
    "bytes=a-b",
    "bytes=0-1,4-5",
    "items=0-1",
    "bytes 0-1",
  ])("ignores the unusable header %j and sends everything", async (range) => {
    const response = await audio({ range });

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("0123456789");
  });

  it("fails if the store answers with a different range", async () => {
    vi.mocked(get).mockImplementation((async () => ({
      ...(await store.get(path)),
      headers: new Headers({ "content-range": "bytes 0-0/10" }),
    })) as never);
    captureConsole();

    expect((await audio({ range: "bytes=2-5" })).status).toBe(502);
  });

  it("answers HEAD without fetching the audio", async () => {
    const response = await audio({}, { method: "HEAD" });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-length")).toBe("10");
    expect(get).not.toHaveBeenCalled();
  });

  it("answers 502 on a store failure, logging nothing about the blob", async () => {
    vi.mocked(head).mockRejectedValue(new Error(`failed for ${path}`));
    const output = captureConsole();

    expect((await audio()).status).toBe(502);
    expect(output()).toContain("Take audio failed");
    expect(output()).not.toContain(path);
  });

  it("answers 500 on a database failure without its query", async () => {
    await db.execute(sql`alter table "takes" rename to "takes_gone"`);
    const output = captureConsole();

    expect((await audio()).status).toBe(500);
    expect(output()).toContain("42P01");
    expect(output()).not.toContain(owner.id);
  });
});
