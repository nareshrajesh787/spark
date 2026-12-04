import type { z } from "zod";
import { InvalidOutputError, ProviderError, type Usage } from "./errors";

/**
 * The most a reply may be billed for, thinking included: a full coaching reply
 * is about 2,000 tokens, and the rest is left for low-level thinking.
 */
export const MAX_OUTPUT_TOKENS = 6_144;

export type LanguageModel = {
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

/** Counts what every reply cost, usable or not, and which model gave it. */
export function meter(model: LanguageModel): {
  model: LanguageModel;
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
