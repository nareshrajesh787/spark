// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync(new URL("./landing.css", import.meta.url), "utf8");

// The base rule shortens durations, not delays: a delayed reveal would still
// hide things from someone who asked for less motion.
it("animates only for people who haven't asked for less motion", () => {
  const start = css.indexOf("@media (prefers-reduced-motion: no-preference)");
  expect(start).toBeGreaterThanOrEqual(0);
  let depth = 0;
  let end = css.indexOf("{", start);
  do {
    if (css[end] === "{") depth++;
    if (css[end] === "}") depth--;
    end++;
  } while (depth > 0);
  const outside = css.slice(0, start) + css.slice(end);
  expect(outside).not.toMatch(/animation|@keyframes/);
  expect(css.slice(start, end)).toMatch(/animation/);
});
