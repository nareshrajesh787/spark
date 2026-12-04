// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  estimateTakeCostUsd,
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

describe("estimateTakeCostUsd", () => {
  const take = {
    durationMs: 20 * 60_000,
    scriptChars: 0,
    speechModel: "assemblyai-stt-3-7",
    languageModel: "gemini-3.5-flash-lite",
  };

  it("covers transcription and the model calls of a long take", () => {
    const estimate = estimateTakeCostUsd(take);
    expect(estimate).toBeGreaterThan(0.08);
    expect(estimate).toBeLessThan(0.2);
  });

  it("grows with the script", () => {
    expect(
      estimateTakeCostUsd({ ...take, scriptChars: 50_000 }),
    ).toBeGreaterThan(estimateTakeCostUsd(take));
  });
});
