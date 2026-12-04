// @vitest-environment node
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Auth } from "@/auth/auth";
import { fakeGoogle, GOOGLE } from "@/auth/google-testing";
import { requireUser } from "@/auth/session";
import { cookieFrom, post, testAuth } from "@/auth/testing";
import type { Db } from "@/db/client";
import { account, session, talks, user } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { saveBirthDate } from "./actions";

const request = vi.hoisted(() => ({
  cookie: "",
  auth: undefined as unknown,
  db: undefined as unknown,
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ cookie: request.cookie }),
  // Better Auth writes here when it signs someone out.
  cookies: async () => ({ set: () => {} }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/auth/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/auth/auth")>()),
  getAuth: () => request.auth,
}));
vi.mock("@/db/client", () => ({ getDb: () => request.db }));

const form = (birthDate?: string) => {
  const data = new FormData();
  if (birthDate !== undefined) data.set("birthDate", birthDate);
  return data;
};

/** Years before the real current date, which the action uses. */
const yearsAgo = (years: number) =>
  `${new Date().getUTCFullYear() - years}-01-01`;

describe("date-of-birth step after Google sign-in", () => {
  let db: Db;
  let auth: Auth;

  beforeEach(async () => {
    db = await createTestDb();
    const idToken = fakeGoogle();
    auth = testAuth(db, { google: GOOGLE });
    Object.assign(request, { auth, db, cookie: "" });
    const response = await auth.handler(
      post("/sign-in/social", {
        provider: "google",
        idToken: { token: idToken() },
      }),
    );
    request.cookie = cookieFrom(response.headers);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("is required before anything protected", async () => {
    await expect(requireUser()).rejects.toThrow("redirect:/birth-date");
  });

  it("saves an old-enough birth date and lets the user in", async () => {
    await expect(saveBirthDate(form("1995-07-04"))).rejects.toThrow(
      "redirect:/dashboard",
    );

    expect(await db.select().from(user)).toMatchObject([
      { birthDate: "1995-07-04" },
    ]);
    await expect(requireUser()).resolves.toMatchObject({ name: "Gia" });
  });

  it("deletes an under-18 account, signs out and says why", async () => {
    const signOut = vi.spyOn(auth.api, "signOut");
    const [row] = await db.select().from(user);
    await db.insert(talks).values({ userId: row!.id, title: "Mine" });

    // Born on 1 January, so 17 or just short of it all year.
    await expect(saveBirthDate(form(yearsAgo(17)))).rejects.toThrow(
      "redirect:/sign-up?error=underage",
    );

    for (const table of [user, account, session, talks]) {
      expect(await db.select().from(table)).toEqual([]);
    }
    expect(signOut).toHaveBeenCalledOnce();
    await expect(requireUser()).rejects.toThrow("redirect:/sign-in");
  });

  it.each([undefined, "", "yesterday", "2001-02-29", "2999-01-01"])(
    "keeps the account and asks again for %j",
    async (value) => {
      await expect(saveBirthDate(form(value))).rejects.toThrow(
        "redirect:/birth-date?error=invalid",
      );

      expect(await db.select().from(user)).toMatchObject([{ birthDate: null }]);
    },
  );

  it.each([yearsAgo(40), yearsAgo(10)])(
    "never changes or deletes once a birth date is set (resubmitting %s)",
    async (again) => {
      await expect(saveBirthDate(form("1995-07-04"))).rejects.toThrow();

      await expect(saveBirthDate(form(again))).rejects.toThrow(
        "redirect:/dashboard",
      );

      expect(await db.select().from(user)).toMatchObject([
        { birthDate: "1995-07-04" },
      ]);
    },
  );

  it("reports a failed save without the birth date", async () => {
    await db.execute(
      sql`alter table "user" add constraint no_writes check (birth_date is null)`,
    );

    const error = await saveBirthDate(form("1995-07-04")).catch(
      (e: unknown) => e as Error,
    );

    expect(error).toMatchObject({ message: "Saving the birth date failed" });
    expect(error).not.toHaveProperty("cause");
  });

  it("requires a session", async () => {
    request.cookie = "";

    await expect(saveBirthDate(form("1995-07-04"))).rejects.toThrow(
      "redirect:/sign-in",
    );
    expect(await db.select().from(user)).toMatchObject([{ birthDate: null }]);
  });
});
