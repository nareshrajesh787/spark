import type { z } from "zod";
import { InvalidOutputError, type Usage } from "./errors";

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
          if (error instanceof InvalidOutputError) record(error.usage);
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
