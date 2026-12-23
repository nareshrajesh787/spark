import { authBaseURL } from "@/auth/base-url";

/**
 * Whether a request that changes something came from the app's own pages. For
 * route handlers, which Next.js doesn't check as it does server actions.
 * Browsers send `Origin` with every POST and DELETE.
 */
export function sameOrigin(request: Request): boolean {
  const own = new URL(authBaseURL(process.env) ?? request.url).origin;
  return request.headers.get("origin") === own;
}
