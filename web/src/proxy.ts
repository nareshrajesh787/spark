import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * A quick redirect for visitors with no session cookie. It doesn't verify the
 * cookie: `requireUser()` is the real check, in every protected page and action.
 */
export function proxy(request: NextRequest) {
  if (getSessionCookie(request)) return NextResponse.next();
  return NextResponse.redirect(new URL("/sign-in", request.url));
}

export const config = {
  matcher: ["/talks/:path*", "/settings/:path*"],
};
