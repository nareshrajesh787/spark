// @vitest-environment node
import { getPayloadFromClientToken } from "@vercel/blob/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureConsole } from "@/auth/console-testing";
import {
  BASE_URL,
  cookieFrom,
  post,
  signUpBody,
  testAuth,
} from "@/auth/testing";
import { recordConsent } from "@/consent/repo";
import type { Db } from "@/db/client";
import { consents, uploadGrants, user } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { MAX_TAKE_BYTES, TAKE_MIME_TYPES } from "@/takes/limits";
import { TAKE_ID } from "@/takes/testing";
import { POST } from "./route";

const app = vi.hoisted(() => ({
  auth: undefined as unknown,
  db: undefined as unknown,
}));

vi.mock("@/auth/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/auth/auth")>()),
  getAuth: () => app.auth,
}));
vi.mock("@/db/client", () => ({ getDb: () => app.db }));

describe("POST /api/takes/upload", () => {
  let db: Db;
  let cookie: string;
  let userId: string;

  beforeEach(async () => {
    // Signs client tokens locally; nothing is sent anywhere.
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_teststore_secret");
    db = await createTestDb();
    const auth = testAuth(db);
    Object.assign(app, { auth, db });
    const response = await auth.handler(post("/sign-up/email", signUpBody()));
    cookie = cookieFrom(response.headers);
    [{ id: userId }] = await db.select().from(user);
    await recordConsent(db, userId, new Date());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const send = (body: string, sessionCookie = cookie) =>
    POST(
      new Request(`${BASE_URL}/api/takes/upload`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: sessionCookie },
        body,
      }),
    );

  const tokenRequest = (pathname: string, clientPayload: string | null) =>
    JSON.stringify({
      type: "blob.generate-client-token",
      payload: { pathname, clientPayload, multipart: false },
    });

  const requestToken = (
    pathname: string,
    sessionCookie = cookie,
    bytes = 5000,
  ) => send(tokenRequest(pathname, JSON.stringify({ bytes })), sessionCookie);

  const ownPath = (name = `${TAKE_ID}.webm`) => `users/${userId}/takes/${name}`;

  it("issues a token limited to that pathname, audio and size", async () => {
    const response = await requestToken(ownPath());

    expect(response.status).toBe(200);
    const { clientToken } = await response.json();
    const payload = getPayloadFromClientToken(clientToken);
    expect(payload).toMatchObject({
      pathname: ownPath(),
      allowedContentTypes: [...TAKE_MIME_TYPES],
      maximumSizeInBytes: 5000,
      addRandomSuffix: false,
      allowOverwrite: false,
    });
    expect(payload).not.toHaveProperty("onUploadCompleted");
  });

  it("refuses an account that has not agreed", async () => {
    await db.delete(consents);

    const response = await requestToken(ownPath());

    expect(response.status).toBe(403);
    expect((await response.json()).error).toMatch(/agree/);
    expect(await db.select().from(uploadGrants)).toEqual([]);
  });

  it("issues a token that expires in ten minutes", async () => {
    const before = Date.now();

    const { clientToken } = await (await requestToken(ownPath())).json();

    const { validUntil } = getPayloadFromClientToken(clientToken);
    expect(validUntil).toBeGreaterThanOrEqual(before + 10 * 60_000);
    expect(validUntil).toBeLessThanOrEqual(Date.now() + 10 * 60_000);
  });

  it("reserves the size asked for", async () => {
    await requestToken(ownPath(), cookie, MAX_TAKE_BYTES);

    expect(await db.select().from(uploadGrants)).toMatchObject([
      {
        pathname: ownPath(),
        userId,
        bytes: MAX_TAKE_BYTES,
        state: "pending",
      },
    ]);
  });

  it.each([
    null,
    "",
    "not json",
    "null",
    "5000",
    "{}",
    '{"bytes":"5000"}',
    '{"bytes":10.5}',
    '{"bytes":0}',
    '{"bytes":-1}',
    `{"bytes":${MAX_TAKE_BYTES + 1}}`,
    '{"bytes":1e400}',
  ])("answers 400 to the size %j", async (clientPayload) => {
    const response = await send(tokenRequest(ownPath(), clientPayload));

    expect(response.status).toBe(400);
    expect(await db.select().from(uploadGrants)).toEqual([]);
  });

  it("answers 429, saying why, to an upload over a limit", async () => {
    await db.insert(uploadGrants).values({
      pathname: ownPath("earlier.webm"),
      userId,
      bytes: 150 * 1024 * 1024,
      state: "stored",
    });

    const response = await requestToken(ownPath());

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({
      error: expect.stringContaining("150 MB of recording space"),
    });
  });

  it("reserves nothing for a request it refuses", async () => {
    await requestToken(`users/other/takes/${TAKE_ID}.webm`);
    await requestToken(ownPath(`${TAKE_ID}.html`));
    await requestToken(ownPath(), "");

    expect(await db.select().from(uploadGrants)).toEqual([]);
  });

  it("rejects when signed out", async () => {
    const response = await requestToken(ownPath(), "");

    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain("vercel_blob_client");
  });

  it("rejects a user who hasn't passed the age check", async () => {
    await db.update(user).set({ birthDate: null });

    expect((await requestToken(ownPath())).status).toBe(401);
  });

  it.each(["html", "mov", "exe", "webm.html", ""])(
    "rejects non-audio content type (.%s)",
    async (extension) => {
      const response = await requestToken(ownPath(`${TAKE_ID}.${extension}`));

      expect(response.status).toBe(400);
    },
  );

  it("rejects pathname under another user's prefix", async () => {
    const response = await requestToken(`users/other/takes/${TAKE_ID}.webm`);

    expect(response.status).toBe(403);
  });

  it.each([
    (id: string) => `users/${id}/../other/takes/${TAKE_ID}.webm`,
    (id: string) => `users/${id}/..%2Fother/takes/${TAKE_ID}.webm`,
    (id: string) => `users/${id}%2Ftakes%2F${TAKE_ID}.webm`,
    (id: string) => `users/${id}x/takes/${TAKE_ID}.webm`,
  ])("rejects a pathname that escapes the prefix (%#)", async (path) => {
    expect((await requestToken(path(userId))).status).toBe(403);
  });

  it.each([
    "takes/nope.webm",
    `takes/sub/${TAKE_ID}.webm`,
    `${TAKE_ID}.webm`,
    `takes/${TAKE_ID}.webm?x=1`,
  ])("rejects a pathname that isn't a take's: %s", async (rest) => {
    expect((await requestToken(`users/${userId}/${rest}`)).status).toBe(400);
  });

  it.each([
    "not json",
    "null",
    "{}",
    JSON.stringify({ type: "blob.generate-client-token" }),
    JSON.stringify({ type: "blob.upload-completed", payload: {} }),
  ])("answers 400 to the body %s", async (body) => {
    expect((await send(body)).status).toBe(400);
  });

  it("refuses a pathname it has already allowed", async () => {
    await requestToken(ownPath(), cookie, MAX_TAKE_BYTES);

    const response = await requestToken(ownPath(), cookie, 1);

    expect(response.status).toBe(429);
    expect(await db.select().from(uploadGrants)).toMatchObject([
      { bytes: MAX_TAKE_BYTES },
    ]);
  });

  it("holds no space when no token could be issued", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    captureConsole();

    expect((await requestToken(ownPath())).status).toBe(500);

    expect(await db.select().from(uploadGrants)).toEqual([]);
  });

  it("fails without leaking details when the store isn't configured", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    const output = captureConsole();

    const response = await requestToken(ownPath());

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("BLOB_READ_WRITE_TOKEN");
    expect(output()).toContain("Upload token failed");
  });
});
