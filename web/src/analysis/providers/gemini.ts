// Gemini's Interactions API, as documented on 2026-12-03:
// https://ai.google.dev/api/interactions-api
import { z } from "zod";
import { InvalidOutputError, ProviderError } from "./errors";
import { readReply, send, type Fetch } from "./http";
import { describeIssues, MAX_OUTPUT_TOKENS, type LanguageModel } from "./model";
import { estimateTokens } from "./pricing";

const URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const API_REVISION = "2026-05-20";
const TIMEOUT_MS = 120_000;

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

const interactionSchema = z.object({
  model: z.string().optional(),
  status: z.string(),
  steps: z
    .array(
      z.object({
        type: z.string(),
        content: z
          .array(z.object({ type: z.string(), text: z.string().optional() }))
          .optional(),
      }),
    )
    .default([]),
  usage: z
    .object({
      total_input_tokens: z.number().optional(),
      total_output_tokens: z.number().optional(),
      total_thought_tokens: z.number().default(0),
    })
    .optional(),
});

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function createGemini({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  fetch = globalThis.fetch,
}: {
  apiKey: string;
  model?: string;
  fetch?: Fetch;
}): LanguageModel {
  return {
    async generate({ system, user, schema }) {
      const jsonSchema: Record<string, unknown> = z.toJSONSchema(schema);
      delete jsonSchema.$schema;

      const response = await send(
        "gemini",
        fetch,
        URL,
        {
          method: "POST",
          headers: {
            "x-goog-api-key": apiKey,
            "api-revision": API_REVISION,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model,
            system_instruction: system,
            input: user,
            // Otherwise Google keeps the transcript and the reply for weeks.
            store: false,
            generation_config: {
              max_output_tokens: MAX_OUTPUT_TOKENS,
              // The lowest level every configurable Flash model accepts.
              thinking_level: "low",
            },
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: jsonSchema,
            },
          }),
        },
        TIMEOUT_MS,
      );
      const reply = await readReply("gemini", response, interactionSchema);
      const worst = {
        model: reply.model ?? model,
        inputTokens: estimateTokens(system + user + JSON.stringify(jsonSchema)),
        outputTokens: MAX_OUTPUT_TOKENS,
      };
      const billed = reply.usage;
      const usage =
        billed?.total_input_tokens === undefined ||
        billed.total_output_tokens === undefined
          ? worst
          : {
              model: worst.model,
              inputTokens: billed.total_input_tokens,
              // Thinking is billed as output.
              outputTokens:
                billed.total_output_tokens + billed.total_thought_tokens,
            };

      if (reply.status === "incomplete") {
        throw new InvalidOutputError("reply: cut off; be shorter", usage);
      }
      if (reply.status !== "completed") {
        throw new ProviderError(
          "gemini",
          "generation-failed",
          true,
          undefined,
          worst,
        );
      }
      const text = reply.steps
        .filter((step) => step.type === "model_output")
        .flatMap((step) => step.content ?? [])
        .map((part) => (part.type === "text" ? (part.text ?? "") : ""))
        .join("");
      const json = parseJson(text);
      if (json === undefined) {
        throw new InvalidOutputError("reply: not valid JSON", usage);
      }
      const parsed = schema.safeParse(json);
      if (!parsed.success) {
        throw new InvalidOutputError(describeIssues(parsed.error), usage);
      }
      return { value: parsed.data, ...usage };
    },
  };
}

export function geminiFromEnv(
  env: Record<string, string | undefined> = process.env,
  fetch?: Fetch,
): LanguageModel {
  if (!env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not set");
  return createGemini({
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL || undefined,
    fetch,
  });
}
