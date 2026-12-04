// Response headers for everything the app serves. Shared with the end-to-end
// harness (`e2e/harness/start.mjs`), so that the tests record under them.
const headers = [
  // No page may be framed. Deliberately the only CSP directive.
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    // `microphone=()` would silently break recording.
    key: "Permissions-Policy",
    value: "microphone=(self), camera=(), geolocation=()",
  },
];

export async function securityHeaders() {
  return [{ source: "/:path*", headers }];
}
