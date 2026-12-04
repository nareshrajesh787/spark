// What provider calls cost, for the monthly cap. Prices in US dollars, checked
// 2026-12-03 at https://www.assemblyai.com/pricing and
// https://ai.google.dev/gemini-api/docs/pricing. Where a price rises on
// 2027-01-01, the later one is used.
import type { Usage } from "./errors";

const PER_HOUR: Record<string, number> = {
  "assemblyai-stt-3-7": 0.21,
  "universal-2": 0.15,
};
const UNKNOWN_PER_HOUR = 0.21;

const PER_MILLION_TOKENS: Record<string, { input: number; output: number }> = {
  "gemini-3.1-flash-lite": { input: 0.25, output: 1.5 },
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-3.6-flash": { input: 1.5, output: 7.5 },
  "gemini-3.8-flash": { input: 1.5, output: 7.5 },
};
/** The dearest Gemini model, so that a new id can't slip past the cap. */
const UNKNOWN_PER_MILLION = { input: 4, output: 20 };

export const transcriptionCostUsd = (durationMs: number, model: string) =>
  (durationMs / 3_600_000) * (PER_HOUR[model] ?? UNKNOWN_PER_HOUR);

export function modelCostUsd({ model, inputTokens, outputTokens }: Usage) {
  const family = Object.keys(PER_MILLION_TOKENS).find((id) =>
    model.startsWith(id),
  );
  const price = family ? PER_MILLION_TOKENS[family] : UNKNOWN_PER_MILLION;
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}

/** Judging and coaching, each repaired once. */
const MOST_CALLS = 4;

/** A generous guess at a take's whole cost, to reserve before the first call. */
export function estimateTakeCostUsd(take: {
  durationMs: number;
  scriptChars: number;
  speechModel: string;
  languageModel: string;
}) {
  const inputTokens = Math.ceil(
    4_000 + take.scriptChars / 3 + (take.durationMs / 60_000) * 800,
  );
  const call = modelCostUsd({
    model: take.languageModel,
    inputTokens,
    outputTokens: 4_000,
  });
  return (
    transcriptionCostUsd(take.durationMs, take.speechModel) + MOST_CALLS * call
  );
}
