import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ageStanding } from "./age";
import { getAuth } from "./auth";
import { logSafely } from "./log";

export type CurrentUser = { id: string; email: string; name: string };

/** Ready to show where an action can't redirect to sign-in. */
export const SIGNED_OUT =
  "You’ve been signed out. Sign in in another tab, then try again.";

const toCurrentUser = ({ id, email, name }: CurrentUser): CurrentUser => ({
  id,
  email,
  name,
});

type SessionOptions = {
  /**
   * Neither writes cookies nor extends the session. For server actions called
   * from a screen that may hold something unsaved (see `Auth.peekSession`).
   */
  keepCookies?: boolean;
};

/**
 * The session behind a request's cookies, or null. Always look sessions up
 * through this: a database error here carries the session token, and Next.js
 * logs whatever is thrown, so only a plain error leaves.
 *
 * This doesn't apply the age check; use `requireUser()` or `currentUser()` for
 * anything protected.
 */
export async function readSession(
  requestHeaders: Headers,
  { keepCookies = false }: SessionOptions = {},
) {
  const auth = getAuth();
  try {
    return await (keepCookies
      ? auth.peekSession(requestHeaders)
      : auth.api.getSession({ headers: requestHeaders }));
  } catch (error) {
    logSafely("error", "Session lookup failed", error);
    throw new Error("Session lookup failed");
  }
}

/**
 * `requireUser()` without the redirect, for route handlers and for actions that
 * must not leave the page: the signed-in user who has passed the age check, or
 * null.
 */
export async function currentUser(
  requestHeaders: Headers,
  options?: SessionOptions,
): Promise<CurrentUser | null> {
  const session = await readSession(requestHeaders, options);
  return session &&
    ageStanding(session.user.birthDate, new Date()) === "allowed"
    ? toCurrentUser(session.user)
    : null;
}

/**
 * The signed-in user, for every protected page and server action.
 * Redirects to `/sign-in` when signed out, to the date-of-birth step when the
 * age check hasn't happened yet (after a first Google sign-in), and to
 * `/age-restricted` when the account is under the minimum age: it may have been
 * made when the minimum was lower.
 */
export async function requireUser(): Promise<CurrentUser> {
  const { user, standing } = await requireBirthDate();
  if (standing === "refused") redirect("/age-restricted");
  return user;
}

/**
 * The signed-in account holder, whatever their age. Only for deleting the
 * account, which one refused for its age must still be able to do.
 */
export async function requireAccountHolder(): Promise<CurrentUser> {
  return (await requireBirthDate()).user;
}

async function requireBirthDate() {
  // Read headers first: it marks the caller as request-time, so a build never
  // gets as far as needing auth's environment variables.
  const requestHeaders = await headers();
  const session = await readSession(requestHeaders);
  if (!session) redirect("/sign-in");
  const standing = ageStanding(session.user.birthDate, new Date());
  if (standing === "unchecked") redirect("/birth-date");
  return { user: toCurrentUser(session.user), standing };
}
