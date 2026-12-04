import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * A quick redirect for visitors with no session cookie. It doesn't verify the
 * cookie: `requireUser()` is the real check, in every protected page and action.
 *
 * Server actions pass through to that check. They can be posted to paths this
 * doesn't cover anyway, and `saveTake` has to tell a signed-out recorder so: a
 * redirect from here would take the unsaved recording with it.
 */
export function proxy(request: NextRequest) {
  const isAction =
    request.method === "POST" && request.headers.has("next-action");
  if (isAction || getSessionCookie(request)) return NextResponse.next();
  return NextResponse.redirect(new URL("/sign-in", request.url));
}

export const config = {
  matcher: ["/dashboard/:path*", "/talks/:path*", "/settings/:path*"],
};
