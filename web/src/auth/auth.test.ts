// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db/client";
import { account, session, user } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { auth, getAuth, googleCredentials, type Auth } from "./auth";
import { fakeGoogle, GOOGLE } from "./google-testing";
import { cookieFrom, post, signUpBody, testAuth } from "./testing";

const UNDERAGE = "Spark is for people 13 and older.";

describe("auth", () => {
  let db: Db;
  let api: Auth;

  beforeEach(async () => {
    db = await createTestDb();
    api = testAuth(db);
  });

  const expectNoRows = async () => {
    expect(await db.select().from(user)).toEqual([]);
    expect(await db.select().from(account)).toEqual([]);
    expect(await db.select().from(session)).toEqual([]);
  };

  describe("email sign-up", () => {
    it("rejects sign-up under 13", async () => {
      await expect(
        api.api.signUpEmail({ body: signUpBody({ birthDate: "2014-12-02" }) }),
      ).rejects.toMatchObject({ body: { message: UNDERAGE } });
      await expectNoRows();
    });

    it("rejects an under-13 request sent straight to the HTTP API", async () => {
      const response = await api.handler(
        post("/sign-up/email", signUpBody({ birthDate: "2013-12-03" })),
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ message: UNDERAGE });
      expect(response.headers.getSetCookie()).toEqual([]);
      await expectNoRows();
    });

    it.each([
      ["missing", undefined],
      ["null", null],
      ["empty", ""],
      ["a number", 20000517],
      ["not a real date", "2001-02-29"],
      ["in the future", "2030-01-01"],
      ["implausibly old", "0001-01-01"],
    ])("rejects a birth date that is %s", async (_label, birthDate) => {
      const response = await api.handler(
        post("/sign-up/email", signUpBody({ birthDate })),
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        message: "Enter a valid date of birth.",
      });
      await expectNoRows();
    });

    it("accepts someone who turns 13 today", async () => {
      const response = await api.handler(
        post("/sign-up/email", signUpBody({ birthDate: "2013-12-02" })),
      );

      expect(response.status).toBe(200);
      expect(await db.select().from(user)).toMatchObject([
        { email: "sam@example.test", name: "Sam", birthDate: "2013-12-02" },
      ]);
      const [credential] = await db.select().from(account);
      expect(credential?.password).not.toContain("correct-horse-battery");
      expect(cookieFrom(response.headers)).toContain("session_token=");
    });

    it("refuses to create an under-13 user by any internal route", async () => {
      const { internalAdapter } = await api.$context;

      await expect(
        internalAdapter.createUser(
          {
            name: "Kid",
            email: "kid@example.test",
            emailVerified: false,
            birthDate: "2020-01-01",
          },
          { method: "email-password" },
        ),
      ).rejects.toMatchObject({ body: { message: UNDERAGE } });
      await expectNoRows();
    });
  });

  describe("birth date after sign-up", () => {
    it.each([["1990-01-01"], ["2020-01-01"], [""], [null]])(
      "update-user cannot set it to %j",
      async (birthDate) => {
        const signedUp = await api.handler(
          post("/sign-up/email", signUpBody()),
        );
        const cookie = cookieFrom(signedUp.headers);

        const response = await api.handler(
          post("/update-user", { name: "Changed", birthDate }, cookie),
        );

        expect(response.status).toBe(400);
        expect(await db.select().from(user)).toMatchObject([
          { name: "Sam", birthDate: "2000-05-17" },
        ]);
      },
    );

    it("update-user still changes other fields", async () => {
      const signedUp = await api.handler(post("/sign-up/email", signUpBody()));

      const response = await api.handler(
        post("/update-user", { name: "Samira" }, cookieFrom(signedUp.headers)),
      );

      expect(response.status).toBe(200);
      expect(await db.select().from(user)).toMatchObject([
        { name: "Samira", birthDate: "2000-05-17" },
      ]);
    });
  });

  describe("Google sign-in", () => {
    afterEach(() => vi.unstubAllGlobals());

    const signInWithGoogle = async (claims: object = {}) => {
      const idToken = fakeGoogle();
      api = testAuth(db, { google: GOOGLE });
      return api.handler(
        post("/sign-in/social", {
          provider: "google",
          idToken: { token: idToken(claims) },
          birthDate: "1990-01-01",
          additionalData: { birthDate: "1990-01-01" },
        }),
      );
    };

    it("creates a first-time user with no birth date, whatever the request says", async () => {
      const response = await signInWithGoogle({ birthDate: "1990-01-01" });

      expect(response.status).toBe(200);
      expect(await db.select().from(user)).toMatchObject([
        { email: "gia@example.test", birthDate: null },
      ]);
    });

    it("cannot fill in the missing birth date through update-user", async () => {
      const signedIn = await signInWithGoogle();

      const response = await api.handler(
        post(
          "/update-user",
          { birthDate: "1990-01-01" },
          cookieFrom(signedIn.headers),
        ),
      );

      expect(response.status).toBe(400);
      expect(await db.select().from(user)).toMatchObject([{ birthDate: null }]);
    });
  });
});

describe("configuration", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("offers Google only when both credentials are set", () => {
    expect(googleCredentials({})).toBeUndefined();
    expect(googleCredentials({ GOOGLE_CLIENT_ID: "id" })).toBeUndefined();
    expect(googleCredentials({ GOOGLE_CLIENT_SECRET: "s" })).toBeUndefined();
    expect(
      googleCredentials({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "s" }),
    ).toEqual({ clientId: "id", clientSecret: "s" });
  });

  it("needs a secret only when used, not when imported", () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "");

    expect(() => getAuth()).toThrow("BETTER_AUTH_SECRET is not set");
    expect(() => auth.api).toThrow("BETTER_AUTH_SECRET is not set");
  });
});
