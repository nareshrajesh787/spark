// Gemini's Interactions API, as documented on 2026-12-03:
// https://ai.google.dev/api/interactions-api
import { z } from "zod";
import { InvalidOutputError, ProviderError, type Usage } from "./errors";
import { httpError, readReply, send, type Fetch } from "./http";
import {
  CHAT_MAX_OUTPUT_TOKENS,
  describeIssues,
  MAX_OUTPUT_TOKENS,
  type LanguageModel,
  type ModelStream,
  type StreamRequest,
} from "./model";
import { estimateTokens } from "./pricing";

const URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const API_REVISION = "2026-05-20";
const TIMEOUT_MS = 120_000;
/** Under the chat route's time limit, so that it can still save and settle. */
const STREAM_TIMEOUT_MS = 50_000;

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

const usageSchema = z.object({
  total_input_tokens: z.number().optional(),
  total_output_tokens: z.number().optional(),
  total_thought_tokens: z.number().default(0),
});

// Streaming: https://ai.google.dev/gemini-api/docs/streaming (2026-12-22).
const eventSchema = z.object({
  event_type: z.string(),
  index: z.number().optional(),
  step: z.object({ type: z.string() }).optional(),
  delta: z.object({ type: z.string(), text: z.string().optional() }).optional(),
  interaction: z
    .object({
      model: z.string().optional(),
      status: z.string().optional(),
      usage: usageSchema.optional(),
    })
    .optional(),
});

/** The data of each server-sent event, as it arrives. */
async function* sseData(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop()!;
      for (const event of events) {
        const data = event
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        if (data) yield data;
      }
    }
  } finally {
    // Stops the request if it was left early.
    await reader.cancel().catch(() => {});
  }
}

const turn = (role: "user" | "model", text: string) => ({
  type: role === "user" ? "user_input" : "model_output",
  content: [{ type: "text", text }],
});

function billedUsage(
  model: string,
  billed: z.output<typeof usageSchema> | undefined,
): Usage | undefined {
  if (
    billed?.total_input_tokens === undefined ||
    billed.total_output_tokens === undefined
  ) {
    return undefined;
  }
  return {
    model,
    inputTokens: billed.total_input_tokens,
    // Thinking is billed as output.
    outputTokens: billed.total_output_tokens + billed.total_thought_tokens,
  };
}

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
  usage: usageSchema.optional(),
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
  const headers = {
    "x-goog-api-key": apiKey,
    "api-revision": API_REVISION,
    "content-type": "application/json",
  };

  function stream({
    system,
    user,
    history,
    signal,
  }: StreamRequest): ModelStream {
    let usage: Usage | undefined;
    const bad = (code: "bad-response" | "generation-failed" | "network") =>
      new ProviderError("gemini", code, true);

    async function* text() {
      const response = await send(
        "gemini",
        fetch,
        URL,
        {
          method: "POST",
          headers,
          signal,
          body: JSON.stringify({
            model,
            system_instruction: system,
            input: [
              ...history.map((past) => turn(past.role, past.text)),
              turn("user", user),
            ],
            stream: true,
            store: false,
            generation_config: {
              max_output_tokens: CHAT_MAX_OUTPUT_TOKENS,
              thinking_level: "low",
            },
          }),
        },
        STREAM_TIMEOUT_MS,
      );
      if (!response.ok) throw httpError("gemini", response);
      if (!response.body) throw bad("bad-response");

      /** Which steps are the reply, rather than thought about it. */
      const output = new Set<number>();
      try {
        for await (const data of sseData(response.body)) {
          if (data === "[DONE]") break;
          const event = eventSchema.safeParse(parseJson(data));
          if (!event.success) throw bad("bad-response");
          const { event_type, index, step, delta, interaction } = event.data;
          if (event_type === "error") throw bad("generation-failed");
          if (event_type === "step.start" && step?.type === "model_output") {
            output.add(index!);
          }
          if (
            event_type === "step.delta" &&
            output.has(index!) &&
            delta?.type === "text" &&
            delta.text
          ) {
            yield delta.text;
          }
          if (event_type === "interaction.completed") {
            const status = interaction?.status;
            // Cut off at the token limit: what it said still stands.
            if (status !== "completed" && status !== "incomplete") {
              throw bad("generation-failed");
            }
            usage = billedUsage(
              interaction?.model ?? model,
              interaction?.usage,
            );
            return;
          }
        }
      } catch (error) {
        // A dropped connection, a time limit or a stop.
        throw error instanceof ProviderError ? error : bad("network");
      }
      throw bad("bad-response");
    }

    const chunks = text();
    return {
      [Symbol.asyncIterator]: () => chunks,
      get usage() {
        return usage;
      },
    };
  }

  return {
    stream,
    async generate({ system, user, schema }) {
      const jsonSchema: Record<string, unknown> = z.toJSONSchema(schema);
      delete jsonSchema.$schema;

      const response = await send(
        "gemini",
        fetch,
        URL,
        {
          method: "POST",
          headers,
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
