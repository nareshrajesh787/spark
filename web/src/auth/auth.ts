import { betterAuth, type BetterAuthOptions } from "better-auth";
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
import { authBaseURL } from "./base-url";
import { logSafely } from "./log";

export type GoogleCredentials = { clientId: string; clientSecret: string };

export type AuthConfig = {
  db: Db;
  secret: string;
  /** Public origin of the app. Derived from each request when absent. */
  baseURL?: string;
  /** Google sign-in is off when absent. */
  google?: GoogleCredentials;
  now?: () => Date;
  /** Forces rate limiting on or off. By default it runs in production only. */
  rateLimit?: boolean;
};

const badRequest = (message: string) =>
  new APIError("BAD_REQUEST", { message });

export function createAuth({
  db,
  secret,
  baseURL,
  google,
  now = () => new Date(),
  rateLimit,
}: AuthConfig) {
  /** The 13+ rule, applied to a birth date from outside. */
  const assertAllowedBirthDate = (value: unknown) => {
    const today = now();
    const birthDate = parseBirthDate(value, today);
    if (!birthDate) throw badRequest(INVALID_BIRTH_DATE_MESSAGE);
    if (!isOldEnough(birthDate, today)) throw badRequest(UNDERAGE_MESSAGE);
  };

  // Postgres rejects some of these, and a name never needs any.
  const assertPlainName = (name: unknown) => {
    if (typeof name === "string" && /\p{Cc}/u.test(name)) {
      throw badRequest("Name can't contain control characters.");
    }
  };

  const options = {
    secret,
    baseURL,
    database: drizzleAdapter(db, { provider: "pg", schema, transaction: true }),
    emailAndPassword: { enabled: true },
    logger: { log: logSafely },
    // Without this, unexpected errors are printed whole, past the logger.
    // They reach `handler` below instead.
    onAPIError: { throw: true },
    // Set explicitly: Better Auth turns the check off under `NODE_ENV=test`.
    advanced: { disableOriginCheck: false },
    // Counted in the database, so all serverless instances share the limits.
    rateLimit: { storage: "database" as const, enabled: rateLimit },
    account: { encryptOAuthTokens: true },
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
      // ID tokens are signed profile data that nothing reads back.
      account: {
        create: { before: async () => ({ data: { idToken: null } }) },
        update: { before: async () => ({ data: { idToken: null } }) },
      },
      user: {
        // Backstop for every other way Better Auth can create a user.
        create: {
          before: async (user) => {
            assertPlainName(user.name);
            if (user.birthDate != null) assertAllowedBirthDate(user.birthDate);
          },
        },
        // No auth endpoint may set or change it. The date-of-birth step writes
        // it directly, once (see `birth-date.ts`).
        update: {
          before: async (changes) => {
            assertPlainName(changes.name);
            if (changes.birthDate !== undefined) {
              throw badRequest("Date of birth can't be changed.");
            }
          },
        },
      },
    },
  } satisfies BetterAuthOptions;

  const server = betterAuth({
    ...options,
    // Must stay last: it copies the other plugins' cookies into Next.js.
    plugins: [nextCookies()],
  });

  /** The same server without `nextCookies()`, made when first needed. */
  let reader: ReturnType<typeof betterAuth<typeof options>> | undefined;

  /**
   * `api.getSession` that leaves cookies alone, for server actions: writing one
   * there makes Next.js render the page again, and a page whose session has
   * gone then redirects, taking anything unsaved with it. Doesn't extend the
   * session either, as the browser would not hear of it.
   */
  const peekSession = (headers: Headers) => {
    reader ??= betterAuth(options);
    return reader.api.getSession({ headers, query: { disableRefresh: true } });
  };

  /** Better Auth's request handler, with nothing unexpected escaping it. */
  const handler = async (request: Request) => {
    try {
      return await server.handler(request);
    } catch (error) {
      logSafely("error", "Request failed", error);
      return new Response(null, { status: 500 });
    }
  };

  return { ...server, handler, fetch: handler, peekSession };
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
    const baseURL = authBaseURL(process.env);
    // Otherwise the trusted origin would come from each request's headers.
    if (!baseURL && process.env.NODE_ENV === "production") {
      throw new Error("BETTER_AUTH_URL is not set");
    }
    instance = createAuth({
      db: getDb(),
      secret,
      baseURL,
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
