import type { MetadataRoute } from "next";
import { siteURL } from "@/brand/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/dashboard",
        "/talks",
        "/practice",
        "/welcome",
        "/progress",
        "/settings",
      ],
    },
    sitemap: new URL("/sitemap.xml", siteURL(process.env)).href,
  };
}
