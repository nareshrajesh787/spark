// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MAX_OUTPUT_TOKENS } from "./model";
import {
  estimateTakeCostUsd,
  estimateTokens,
  modelCostUsd,
  transcriptionCostUsd,
} from "./pricing";

describe("transcriptionCostUsd", () => {
  it("charges the hourly rate of the speech model", () => {
    expect(transcriptionCostUsd(3_600_000, "assemblyai-stt-3-7")).toBeCloseTo(
      0.21,
    );
    expect(transcriptionCostUsd(1_800_000, "universal-2")).toBeCloseTo(0.075);
  });

  it("assumes the dearer rate for a model it does not know", () => {
    expect(transcriptionCostUsd(3_600_000, "something-new")).toBeCloseTo(0.21);
  });
});

describe("modelCostUsd", () => {
  const million = { inputTokens: 1_000_000, outputTokens: 1_000_000 };

  it("charges per million input and output tokens", () => {
    expect(
      modelCostUsd({ model: "gemini-3.5-flash-lite", ...million }),
    ).toBeCloseTo(2.8);
  });

  it("matches a versioned model id to its family", () => {
    expect(
      modelCostUsd({ model: "gemini-3.1-flash-lite-001", ...million }),
    ).toBeCloseTo(1.75);
  });

  it("assumes an expensive model when the id is unknown", () => {
    expect(modelCostUsd({ model: "mystery", ...million })).toBeCloseTo(24);
  });
});

describe("estimateTokens", () => {
  it("counts each digit, and one token for every two other bytes", () => {
    expect(estimateTokens("123456")).toBe(6);
    expect(estimateTokens("abcd")).toBe(2);
    expect(estimateTokens("\u6cb3\u6d41")).toBe(3);
    expect(estimateTokens("")).toBe(0);
  });
});

describe("estimateTakeCostUsd", () => {
  const take = {
    durationMs: 20 * 60_000,
    prompt: "Judge this.",
    speechModel: "assemblyai-stt-3-7",
    languageModel: "gemini-3.5-flash-lite",
  };

  it("reserves four replies at the output cap, beside transcription", () => {
    const replies = modelCostUsd({
      model: take.languageModel,
      inputTokens: 0,
      outputTokens: 4 * MAX_OUTPUT_TOKENS,
    });
    expect(estimateTakeCostUsd(take)).toBeGreaterThan(0.07 + replies);
    expect(estimateTakeCostUsd(take)).toBeLessThan(0.3);
  });

  it("grows with the prompt and the length of the take", () => {
    const base = estimateTakeCostUsd(take);
    expect(
      estimateTakeCostUsd({ ...take, prompt: "x".repeat(100_000) }),
    ).toBeGreaterThan(base);
    expect(estimateTakeCostUsd({ ...take, durationMs: 60_000 })).toBeLessThan(
      base,
    );
  });
});
