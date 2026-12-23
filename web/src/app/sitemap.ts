import type { MetadataRoute } from "next";
import { siteURL } from "@/brand/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = ["/", "/sample", "/sign-up", "/sign-in", "/privacy", "/terms"];
  return paths.map((path) => ({
    url: new URL(path, siteURL(process.env)).href,
  }));
}
