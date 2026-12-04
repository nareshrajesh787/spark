import { authBaseURL } from "@/auth/base-url";

const LIVE = "https://spark-orcin-one.vercel.app";

/** The origin that shared links, the sitemap and the preview image point at. */
export const siteURL = (env: Record<string, string | undefined>) =>
  authBaseURL(env) ?? LIVE;
