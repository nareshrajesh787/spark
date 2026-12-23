import type { z } from "zod";
import { InvalidOutputError, ProviderError, type Usage } from "./errors";

/**
 * The most a reply may be billed for, thinking included: a full coaching reply
 * is about 2,000 tokens, and the rest is left for low-level thinking.
 */
export const MAX_OUTPUT_TOKENS = 6_144;

/** The most a chat reply may be billed for, thinking included. */
export const CHAT_MAX_OUTPUT_TOKENS = 2_048;

export type ChatTurn = { role: "user" | "model"; text: string };

export type StreamRequest = {
  system: string;
  /** The newest turn, after `history`. */
  user: string;
  history: ChatTurn[];
  signal?: AbortSignal;
};

/** A reply's text as it arrives, to be read once. */
export type ModelStream = AsyncIterable<string> & {
  /** What was billed, once the provider has said. */
  readonly usage: Usage | undefined;
};

export type LanguageModel = {
  /**
   * A free-text reply, piece by piece. Reading it throws `ProviderError` when
   * the model didn't reply or didn't finish.
   */
  stream(req: StreamRequest): ModelStream;
  /**
   * One reply fitting `schema`. Throws `InvalidOutputError` when the model
   * replied with something else, and `ProviderError` when it didn't reply.
   */
  generate<T>(req: {
    system: string;
    user: string;
    schema: z.ZodType<T>;
  }): Promise<{ value: T } & Usage>;
};

/** All that analysing a take asks of a model. */
export type JsonModel = Pick<LanguageModel, "generate">;

/** Counts what every reply cost, usable or not, and which model gave it. */
export function meter(model: JsonModel): {
  model: JsonModel;
  calls: Usage[];
} {
  const calls: Usage[] = [];
  const record = ({ model, inputTokens, outputTokens }: Usage) =>
    calls.push({ model, inputTokens, outputTokens });
  return {
    calls,
    model: {
      async generate(req) {
        try {
          const reply = await model.generate(req);
          record(reply);
          return reply;
        } catch (error) {
          if (
            (error instanceof InvalidOutputError ||
              error instanceof ProviderError) &&
            error.usage
          ) {
            record(error.usage);
          }
          throw error;
        }
      },
    },
  };
}

/** What was wrong with a reply, by field, without quoting it. */
export const describeIssues = (error: z.ZodError) =>
  error.issues
    .slice(0, 10)
    .map((issue) => `${issue.path.join(".") || "reply"}: ${issue.message}`)
    .join("; ");
