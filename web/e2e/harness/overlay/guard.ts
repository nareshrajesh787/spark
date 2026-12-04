/** The stand-ins refuse to load anywhere but a local development server. */
if (process.env.NODE_ENV === "production" || process.env.VERCEL) {
  throw new Error("The e2e stand-ins never run in a build or deployment");
}
