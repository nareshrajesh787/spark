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
import type { Db } from "@/db/client";
import { user } from "@/db/schema";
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

  const requestToken = (pathname: string, sessionCookie = cookie) =>
    send(
      JSON.stringify({
        type: "blob.generate-client-token",
        payload: { pathname, clientPayload: null, multipart: false },
      }),
      sessionCookie,
    );

  const ownPath = (name = `${TAKE_ID}.webm`) => `users/${userId}/takes/${name}`;

  it("issues a token limited to that pathname, audio and 100 MB", async () => {
    const response = await requestToken(ownPath());

    expect(response.status).toBe(200);
    const { clientToken } = await response.json();
    const payload = getPayloadFromClientToken(clientToken);
    expect(payload).toMatchObject({
      pathname: ownPath(),
      allowedContentTypes: [...TAKE_MIME_TYPES],
      maximumSizeInBytes: MAX_TAKE_BYTES,
      addRandomSuffix: false,
      allowOverwrite: false,
    });
    expect(payload).not.toHaveProperty("onUploadCompleted");
  });

  it("issues a token that expires in ten minutes", async () => {
    const before = Date.now();

    const { clientToken } = await (await requestToken(ownPath())).json();

    const { validUntil } = getPayloadFromClientToken(clientToken);
    expect(validUntil).toBeGreaterThanOrEqual(before + 10 * 60_000);
    expect(validUntil).toBeLessThanOrEqual(Date.now() + 10 * 60_000);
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

  it("fails without leaking details when the store isn't configured", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    const output = captureConsole();

    const response = await requestToken(ownPath());

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("BLOB_READ_WRITE_TOKEN");
    expect(output()).toContain("Upload token failed");
  });
});
