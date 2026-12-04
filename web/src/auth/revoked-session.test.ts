// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db/client";
import { session } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import {
  discardUpload,
  removeTake,
  saveTake,
  uploadAllowance,
} from "@/takes/actions";
import { takeInput } from "@/takes/testing";
import { saveScript } from "@/talks/actions";
import { cookieFrom, post, signUpBody, testAuth } from "./testing";

const request = vi.hoisted(() => ({
  cookie: "",
  auth: undefined as unknown,
  db: undefined as unknown,
  /** Every cookie written the way a server action writes one. */
  written: [] as string[],
}));

// Better Auth reaches Next.js's cookies through this module. It is inlined in
// `vitest.config.mts` so that the mock applies to its import too.
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ cookie: request.cookie }),
  cookies: async () => ({
    set: (name: string) => void request.written.push(name),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/auth/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/auth/auth")>()),
  getAuth: () => request.auth,
}));
vi.mock("@/db/client", () => ({ getDb: () => request.db }));

const DAY = 24 * 60 * 60 * 1000;
const TALK = "99999999-9999-4999-8999-999999999999";

/** Actions run behind a screen that may hold something unsaved. */
const ACTIONS: [string, () => Promise<unknown>][] = [
  ["saveTake", () => saveTake(takeInput("someone"))],
  ["discardUpload", () => discardUpload(TALK, "audio/webm")],
  ["removeTake", () => removeTake(TALK)],
  ["uploadAllowance", () => uploadAllowance(1000)],
  ["saveScript", () => saveScript(TALK, "words")],
];

describe("an action behind unsaved work", () => {
  let db: Db;

  beforeEach(async () => {
    db = await createTestDb();
    const auth = testAuth(db);
    Object.assign(request, { auth, db });
    const response = await auth.handler(post("/sign-up/email", signUpBody()));
    request.cookie = cookieFrom(response.headers);
    request.written.length = 0;
  });

  afterEach(() => vi.restoreAllMocks());

  it("still refuses a revoked session", async () => {
    await db.delete(session);

    expect(await saveTake(takeInput("someone"))).toMatchObject({
      signedOut: true,
    });
    expect(await removeTake(TALK)).toHaveProperty("error");
  });

  // A cookie written in a server action makes Next.js render the page again,
  // and the page's `requireUser()` would then redirect.
  it.each(ACTIONS)(
    "%s writes no cookie when the session was revoked elsewhere",
    async (_, act) => {
      await db.delete(session);

      await act();

      expect(request.written).toEqual([]);
    },
  );

  it.each(ACTIONS)(
    "%s writes no cookie when the session is due a refresh",
    async (_, act) => {
      // Six days left of seven.
      await db
        .update(session)
        .set({ expiresAt: new Date(Date.now() + 5 * DAY) });

      await act();

      expect(request.written).toEqual([]);
    },
  );
});
