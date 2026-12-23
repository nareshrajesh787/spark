// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { siteURL } from "@/brand/site";
import Icon from "./icon";
import manifest from "./manifest";
import robots from "./robots";
import sitemap from "./sitemap";

afterEach(() => vi.unstubAllEnvs());

describe("siteURL", () => {
  it("is the configured origin", () => {
    expect(siteURL({ BETTER_AUTH_URL: "https://spark.example" })).toBe(
      "https://spark.example",
    );
  });

  it("falls back to the live site", () => {
    expect(siteURL({})).toBe("https://spark-orcin-one.vercel.app");
  });
});

describe("search and install files", () => {
  it("lets crawlers in, but not into the app", () => {
    vi.stubEnv("BETTER_AUTH_URL", "https://spark.example");
    const { rules, sitemap: map } = robots();
    expect(rules).toMatchObject({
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
    });
    expect(map).toBe("https://spark.example/sitemap.xml");
  });

  it("lists the public pages", () => {
    vi.stubEnv("BETTER_AUTH_URL", "https://spark.example");
    expect(sitemap().map((entry) => entry.url)).toEqual([
      "https://spark.example/",
      "https://spark.example/sample",
      "https://spark.example/sign-up",
      "https://spark.example/sign-in",
      "https://spark.example/privacy",
      "https://spark.example/terms",
    ]);
  });

  it("names the app and its home-screen icons", async () => {
    const app = await manifest();
    expect(app.name).toBe("Spark");
    expect(app.icons?.map((icon) => icon.sizes)).toEqual([
      "192x192",
      "512x512",
    ]);
  });

  it("serves the mark as the favicon", async () => {
    const response = await Icon();
    expect(response.headers.get("content-type")).toBe("image/svg+xml");
    expect(await response.text()).toContain("<circle ");
  });
});
