// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Analysis } from "@/db/schema";
import { chatRequest } from "./chat";
import { goodMeasures, judgeInput } from "./testing";

const { talk, words } = judgeInput();
const analysis = (practice: boolean) =>
  ({
    talk: { ...talk, ...(practice && { practice }) },
    transcript: { words },
    measures: goodMeasures(),
    alignment: null,
    judgment: { dimensions: [] },
    coaching: {},
  }) as unknown as Analysis;

const system = (practice: boolean) =>
  chatRequest(analysis(practice), [], "How was it?").system;

describe("chatRequest", () => {
  it("says when the take is an answer to an audience question", () => {
    expect(system(true)).toMatch(/short answer to a likely audience question/i);
    expect(system(false)).not.toMatch(/audience question/i);
  });
});
