// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { matchesGlob } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = (path: string) =>
  fileURLToPath(new URL(`../../../${path}`, import.meta.url));

describe("vercel.json", () => {
  // Without this Vercel never says the browser has gone, and a stopped reply is
  // generated, and billed, to the end.
  it("lets the chat route hear that a reply was stopped", () => {
    const { services } = JSON.parse(readFileSync(root("vercel.json"), "utf8"));
    const route = "src/app/api/takes/[id]/chat/route.ts";
    // Patterns are relative to the service's root.
    const functions = Object.entries<{ supportsCancellation?: boolean }>(
      services.web.functions ?? {},
    );
    const matching = functions.filter(([glob]) => matchesGlob(route, glob));

    expect(existsSync(root(`${services.web.root}${route}`))).toBe(true);
    expect(matching.map(([, options]) => options.supportsCancellation)).toEqual(
      [true],
    );
  });
});
