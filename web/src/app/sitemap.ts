import type { MetadataRoute } from "next";
import { siteURL } from "@/brand/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/sign-up", "/sign-in"].map((path) => ({
    url: new URL(path, siteURL(process.env)).href,
  }));
}
