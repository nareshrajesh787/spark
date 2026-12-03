import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { getDb, type Db } from "@/db/client";
import * as schema from "@/db/schema";
import {
  INVALID_BIRTH_DATE_MESSAGE,
  isOldEnough,
  parseBirthDate,
  UNDERAGE_MESSAGE,
} from "./age";

export type GoogleCredentials = { clientId: string; clientSecret: string };

export type AuthConfig = {
  db: Db;
  secret: string;
  /** Public origin of the app. Derived from each request when absent. */
  baseURL?: string;
  /** Google sign-in is off when absent. */
  google?: GoogleCredentials;
  now?: () => Date;
};

const badRequest = (message: string) =>
  new APIError("BAD_REQUEST", { message });

export function createAuth({
  db,
  secret,
  baseURL,
  google,
  now = () => new Date(),
}: AuthConfig) {
  /** The 13+ rule, applied to a birth date from outside. */
  const assertAllowedBirthDate = (value: unknown) => {
    const today = now();
    const birthDate = parseBirthDate(value, today);
    if (!birthDate) throw badRequest(INVALID_BIRTH_DATE_MESSAGE);
    if (!isOldEnough(birthDate, today)) throw badRequest(UNDERAGE_MESSAGE);
  };

  return betterAuth({
    secret,
    baseURL,
    database: drizzleAdapter(db, { provider: "pg", schema, transaction: true }),
    emailAndPassword: { enabled: true },
    socialProviders: google ? { google } : {},
    user: {
      additionalFields: {
        // Optional only because Google doesn't provide it: email sign-up
        // requires it below, and `requireUser()` requires it of everyone.
        birthDate: { type: "string", required: false },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/sign-up/email") {
          assertAllowedBirthDate(ctx.body?.birthDate);
        }
      }),
    },
    databaseHooks: {
      user: {
        // Backstop for every other way Better Auth can create a user.
        create: {
          before: async (user) => {
            if (user.birthDate != null) assertAllowedBirthDate(user.birthDate);
          },
        },
        // No auth endpoint may set or change it. The date-of-birth step writes
        // it directly, once (see `birth-date.ts`).
        update: {
          before: async (changes) => {
            if (changes.birthDate !== undefined) {
              throw badRequest("Date of birth can't be changed.");
            }
          },
        },
      },
    },
    // Must stay last: it copies the other plugins' cookies into Next.js.
    plugins: [nextCookies()],
  });
}

export type Auth = ReturnType<typeof createAuth>;

export function googleCredentials(
  env: Record<string, string | undefined>,
): GoogleCredentials | undefined {
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } =
    env;
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
}

let instance: Auth | undefined;

/**
 * The app's auth server. Environment variables are read on first call, so
 * builds and tests that never sign anyone in don't need them.
 */
export function getAuth(): Auth {
  if (!instance) {
    const secret = process.env.BETTER_AUTH_SECRET;
    if (!secret) throw new Error("BETTER_AUTH_SECRET is not set");
    instance = createAuth({
      db: getDb(),
      secret,
      baseURL: process.env.BETTER_AUTH_URL || undefined,
      google: googleCredentials(process.env),
    });
  }
  return instance;
}

/** `getAuth()` as a value; nothing is initialised until it is used. */
export const auth: Auth = new Proxy({} as Auth, {
  get: (_target, key) => Reflect.get(getAuth(), key),
  has: (_target, key) => Reflect.has(getAuth(), key),
});
