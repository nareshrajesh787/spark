import { describe, expect, it } from "vitest";
import { readTimeSeconds, wordCount } from "./read-time";

describe("wordCount", () => {
  it.each([
    ["", 0],
    [" \n\t ", 0],
    ["Hello", 1],
    ["  Hello,  there.\n\nGeneral\tKenobi ", 4],
  ])("counts the words of %j", (script, words) => {
    expect(wordCount(script)).toBe(words);
  });
});

describe("readTimeSeconds", () => {
  it.each([
    [0, 0],
    [140, 60],
    [612, 262],
    [1, 0],
    [2, 1],
  ])("reads %i words aloud in %i seconds", (words, seconds) => {
    expect(readTimeSeconds(words)).toBe(seconds);
  });
});
