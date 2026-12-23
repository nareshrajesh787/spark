import { betterAuth, type BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { and, eq, like, lte, sql } from "drizzle-orm";
import { after } from "next/server";
import { getDb, type Db } from "@/db/client";
import * as schema from "@/db/schema";
import { mailConfig, resendMailer, type Mail, type Mailer } from "@/mail/send";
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
  /**
   * Verification and password reset are on only when mail can be sent. Without
   * it, neither exists.
   */
  mail?: {
    send: Mailer;
    /** Keeps a send running after the reply. Next.js's `after` by default. */
    background?: (task: Promise<unknown>) => void;
  };
};

/**
 * How often one IP address may ask for mail, and how often one account is sent
 * it, whoever asks.
 */
const MAIL_LIMIT = { window: 3600, max: 5 };

const badRequest = (message: string) =>
  new APIError("BAD_REQUEST", { message });

export function createAuth({
  db,
  secret,
  baseURL,
  google,
  now = () => new Date(),
  rateLimit,
  mail,
}: AuthConfig) {
  /** Counts one mail to the account, and says whether it may be sent. */
  const mayMail = async (userId: string) => {
    const { rateLimit: counters } = schema;
    const time = now().getTime();
    const stale = lte(counters.lastRequest, time - MAIL_LIMIT.window * 1000);
    // A count whose hour is over says nothing, and is not kept.
    await db.delete(counters).where(and(like(counters.key, "mail:%"), stale));
    const [row] = await db
      .insert(counters)
      .values({
        id: crypto.randomUUID(),
        // Beside Better Auth's counters, whose keys start with an IP address.
        key: `mail:${userId}`,
        count: 1,
        lastRequest: time,
      })
      .onConflictDoUpdate({
        target: counters.key,
        // `lastRequest` is when the hour being counted began.
        set: { count: sql`${counters.count} + 1` },
      })
      .returning({ count: counters.count });
    return row!.count <= MAIL_LIMIT.max;
  };

  /**
   * Never waited for: the reply would take longer for an address with an
   * account than for one without.
   */
  const deliver = (userId: string, message: Mail) => {
    if (!mail) return;
    const send = async () => {
      if (await mayMail(userId)) await mail.send(message);
    };
    const task = send().catch((error: unknown) => {
      // The message holds a status at most, never the address or the link.
      logSafely("error", "Sending mail failed", error);
    });
    (mail.background ?? after)(task);
  };

  /** The age rule, applied to a birth date from outside. */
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
    emailAndPassword: {
      enabled: true,
      ...(mail && {
        revokeSessionsOnPasswordReset: true,
        sendResetPassword: async ({
          user,
          url,
        }: {
          user: { id: string; email: string };
          url: string;
        }) =>
          deliver(user.id, {
            to: user.email,
            subject: "Reset your Spark password",
            text: `Choose a new password here. The link works for an hour.\n\n${url}\n\nIf you didn't ask for this, ignore this email.`,
          }),
        // The link reached them, so the address is theirs.
        onPasswordReset: async ({ user }: { user: { id: string } }) => {
          await db
            .update(schema.user)
            .set({ emailVerified: true })
            .where(eq(schema.user.id, user.id));
        },
      }),
    },
    ...(mail && {
      // Not `requireEmailVerification`: people may sign in and record first.
      emailVerification: {
        sendOnSignUp: true,
        expiresIn: 24 * 60 * 60,
        sendVerificationEmail: async ({
          user,
          url,
        }: {
          user: { id: string; email: string };
          url: string;
        }) => {
          // A page that says how it went, signed in or not.
          const link = new URL(url);
          link.searchParams.set("callbackURL", "/email-confirmed");
          deliver(user.id, {
            to: user.email,
            subject: "Confirm your email for Spark",
            text: `Confirm your email address here. The link works for a day.\n\n${link}\n\nIf you didn't make a Spark account, ignore this email.`,
          });
        },
      },
    }),
    logger: { log: logSafely },
    // Without this, unexpected errors are printed whole, past the logger.
    // They reach `handler` below instead.
    onAPIError: { throw: true },
    // Set explicitly: Better Auth turns the check off under `NODE_ENV=test`.
    advanced: { disableOriginCheck: false },
    // Counted in the database, so all serverless instances share the limits.
    rateLimit: {
      storage: "database" as const,
      enabled: rateLimit,
      ...(mail && {
        customRules: {
          "/request-password-reset": MAIL_LIMIT,
          "/send-verification-email": MAIL_LIMIT,
        },
      }),
    },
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
          after: async (created, context) => {
            if (!mail || context?.path !== "/sign-up/email") return;
            try {
              await db
                .insert(schema.mustVerifyEmail)
                .values({ userId: created.id })
                .onConflictDoNothing();
            } catch (error) {
              // The account stands, and is only asked to verify.
              logSafely("error", "Requiring verification failed", error);
            }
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
    const config = mailConfig(process.env);
    // Otherwise the trusted origin would come from each request's headers.
    if (!baseURL && process.env.NODE_ENV === "production") {
      throw new Error("BETTER_AUTH_URL is not set");
    }
    instance = createAuth({
      db: getDb(),
      secret,
      baseURL,
      google: googleCredentials(process.env),
      mail: config && { send: resendMailer(config) },
    });
  }
  return instance;
}

/** `getAuth()` as a value; nothing is initialised until it is used. */
export const auth: Auth = new Proxy({} as Auth, {
  get: (_target, key) => Reflect.get(getAuth(), key),
  has: (_target, key) => Reflect.has(getAuth(), key),
});
