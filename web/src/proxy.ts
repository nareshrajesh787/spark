import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Two quick redirects on whether there is a session cookie: from a protected
 * page without one to sign-in, and from the landing page with one to the
 * dashboard, which keeps that page static. Neither verifies the cookie:
 * `requireUser()` is the real check, in every protected page and action.
 *
 * Server actions pass through to that check. They can be posted to paths this
 * doesn't cover anyway, and `saveTake` has to tell a signed-out recorder so: a
 * redirect from here would take the unsaved recording with it.
 */
export function proxy(request: NextRequest) {
  const isAction =
    request.method === "POST" && request.headers.has("next-action");
  if (isAction) return NextResponse.next();
  const signedIn = Boolean(getSessionCookie(request));
  const landing = request.nextUrl.pathname === "/";
  if (signedIn !== landing) return NextResponse.next();
  const to = landing ? "/dashboard" : "/sign-in";
  return NextResponse.redirect(new URL(to, request.url));
}

export const config = {
  matcher: [
    "/",
    "/dashboard/:path*",
    "/talks/:path*",
    "/practice/:path*",
    "/welcome",
    "/progress/:path*",
    "/settings/:path*",
  ],
};
