// @vitest-environment node
import { del, head } from "@vercel/blob";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db/client";
import { session, takes, talks, user } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import {
  discardUpload,
  removeTake,
  saveTake,
  uploadAllowance,
} from "@/takes/actions";
import { USER_STORAGE_BYTES } from "@/takes/limits";
import {
  fakeBlobStore,
  grantUpload,
  TAKE_ID,
  takeInput,
} from "@/takes/testing";
import { createTalkAction, saveScript } from "@/talks/actions";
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
  RedirectType: { replace: "replace" },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/auth/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/auth/auth")>()),
  getAuth: () => request.auth,
}));
vi.mock("@/db/client", () => ({ getDb: () => request.db }));
vi.mock("@vercel/blob", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vercel/blob")>()),
  head: vi.fn(),
  del: vi.fn(),
}));

const DAY = 24 * 60 * 60 * 1000;
const TALK = "99999999-9999-4999-8999-999999999999";

/** A new talk, whose success is the redirect to its page. */
async function newTalk() {
  const form = new FormData();
  form.set("title", "Mine");
  await createTalkAction(form).catch((error: Error) => {
    if (!error.message.startsWith("redirect:/talks/")) throw error;
  });
}

/** Actions run behind a screen that may hold something unsaved. */
const ACTIONS: [string, () => Promise<unknown>][] = [
  ["saveTake", () => saveTake(takeInput("someone"))],
  ["discardUpload", () => discardUpload(TALK, "audio/webm")],
  ["removeTake", () => removeTake(TALK)],
  ["uploadAllowance", () => uploadAllowance(1000)],
  ["saveScript", () => saveScript(TALK, "words")],
  ["createTalkAction", newTalk],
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

describe("an action behind unsaved work, refusing", () => {
  let db: Db;
  let userId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const auth = testAuth(db);
    Object.assign(request, { auth, db });
    const response = await auth.handler(post("/sign-up/email", signUpBody()));
    request.cookie = cookieFrom(response.headers);
    [{ id: userId }] = await db.select().from(user);
    vi.mocked(del).mockReset();
    request.written.length = 0;
  });

  afterEach(() => vi.restoreAllMocks());

  const takeRow = () =>
    db
      .insert(takes)
      .values({
        userId,
        kind: "practice",
        blobPathname: `users/${userId}/takes/saved.webm`,
        mimeType: "audio/webm",
        durationMs: 1000,
      })
      .returning();

  /** Each sets up something to do, and says whether the action did it. */
  const PROBES: [string, () => Promise<() => Promise<boolean>>][] = [
    [
      "saveTake",
      async () => {
        const input = takeInput(userId);
        await grantUpload(db, userId);
        const store = fakeBlobStore();
        store.put(input.blobPathname);
        vi.mocked(head).mockImplementation(store.head as never);
        return async () => (await saveTake(input)).ok;
      },
    ],
    [
      "discardUpload",
      async () => async () => {
        await discardUpload(TAKE_ID, "audio/webm");
        return vi.mocked(del).mock.calls.length > 0;
      },
    ],
    [
      "removeTake",
      async () => {
        const [take] = await takeRow();
        return async () => {
          await removeTake(take!.id);
          return (await db.select().from(takes)).length === 0;
        };
      },
    ],
    [
      "uploadAllowance",
      async () => {
        // Full, so that someone signed in is told so.
        await grantUpload(db, userId, { bytes: USER_STORAGE_BYTES });
        return async () => (await uploadAllowance(1000)).message !== null;
      },
    ],
    [
      "saveScript",
      async () => {
        const [talk] = await db
          .insert(talks)
          .values({ userId, title: "Mine" })
          .returning();
        return async () => (await saveScript(talk!.id, "words")).ok;
      },
    ],
    [
      "createTalkAction",
      async () => async () => {
        await newTalk();
        return (await db.select().from(talks)).length === 1;
      },
    ],
  ];

  const SESSIONS: [string, boolean, () => Promise<unknown>][] = [
    ["good", true, async () => {}],
    ["revoked", false, () => db.delete(session)],
    [
      "expired",
      false,
      () => db.update(session).set({ expiresAt: new Date(Date.now() - 1000) }),
    ],
    [
      "without a date of birth",
      false,
      () => db.update(user).set({ birthDate: null }),
    ],
    ["under 18", false, () => db.update(user).set({ birthDate: "2020-01-01" })],
  ];

  describe.each(PROBES)("%s", (_, arrange) => {
    it.each(SESSIONS)(
      "with a session that is %s, acts: %s",
      async (_name, acts, spoil) => {
        const act = await arrange();
        await spoil();

        expect(await act()).toBe(acts);
        expect(request.written).toEqual([]);
      },
    );
  });
});
