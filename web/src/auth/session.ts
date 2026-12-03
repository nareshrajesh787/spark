import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "./auth";

export type CurrentUser = { id: string; email: string; name: string };

/**
 * The signed-in user, for every protected page, server action and route.
 * Redirects to `/sign-in` when signed out, and to the date-of-birth step when
 * the 13+ check hasn't happened yet (after a first Google sign-in).
 */
export async function requireUser(): Promise<CurrentUser> {
  // Read headers first: it marks the caller as request-time, so a build never
  // gets as far as needing auth's environment variables.
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (!session) redirect("/sign-in");
  if (!session.user.birthDate) redirect("/birth-date");
  const { id, email, name } = session.user;
  return { id, email, name };
}
