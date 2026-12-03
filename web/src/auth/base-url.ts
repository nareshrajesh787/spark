/**
 * The app's public origin. A preview gets a new address on every deployment, so
 * there it comes from the one Vercel assigns, never from request headers.
 * Production must set `BETTER_AUTH_URL`.
 */
export function authBaseURL(
  env: Record<string, string | undefined>,
): string | undefined {
  if (env.BETTER_AUTH_URL) return env.BETTER_AUTH_URL;
  if (env.VERCEL_ENV === "preview" && env.VERCEL_URL) {
    return `https://${env.VERCEL_URL}`;
  }
  return undefined;
}
