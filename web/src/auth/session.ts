import { headers } from "next/headers";
import { redirect } from "next/navigation";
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
 * This doesn't apply the 13+ check; use `requireUser()` or `currentUser()` for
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
 * must not leave the page: the signed-in user who has passed the 13+ check, or
 * null.
 */
export async function currentUser(
  requestHeaders: Headers,
  options?: SessionOptions,
): Promise<CurrentUser | null> {
  const session = await readSession(requestHeaders, options);
  return session?.user.birthDate ? toCurrentUser(session.user) : null;
}

/**
 * The signed-in user, for every protected page and server action.
 * Redirects to `/sign-in` when signed out, and to the date-of-birth step when
 * the 13+ check hasn't happened yet (after a first Google sign-in).
 */
export async function requireUser(): Promise<CurrentUser> {
  // Read headers first: it marks the caller as request-time, so a build never
  // gets as far as needing auth's environment variables.
  const requestHeaders = await headers();
  const session = await readSession(requestHeaders);
  if (!session) redirect("/sign-in");
  if (!session.user.birthDate) redirect("/birth-date");
  return toCurrentUser(session.user);
}
