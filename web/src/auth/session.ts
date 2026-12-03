import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "./auth";
import { logSafely } from "./log";

export type CurrentUser = { id: string; email: string; name: string };

/**
 * The session behind a request's cookies, or null. Always look sessions up
 * through this: a database error here carries the session token, and Next.js
 * logs whatever is thrown, so only a plain error leaves.
 *
 * This doesn't apply the 13+ check; use `requireUser()` for anything protected.
 */
export async function readSession(requestHeaders: Headers) {
  const auth = getAuth();
  try {
    return await auth.api.getSession({ headers: requestHeaders });
  } catch (error) {
    logSafely("error", "Session lookup failed", error);
    throw new Error("Session lookup failed");
  }
}

/**
 * The signed-in user, for every protected page, server action and route.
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
  const { id, email, name } = session.user;
  return { id, email, name };
}
