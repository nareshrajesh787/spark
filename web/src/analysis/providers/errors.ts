// Failures of a provider. Neither error ever carries what was sent or received:
// that is transcripts, scripts, signed URLs and keys.

export type ProviderName = "assemblyai" | "gemini";

export type ProviderErrorCode =
  | "network"
  | "http"
  | "bad-response"
  | "transcription-failed"
  | "generation-failed";

export class ProviderError extends Error {
  override name = "ProviderError";

  constructor(
    readonly provider: ProviderName,
    readonly code: ProviderErrorCode,
    /** Whether the same call might succeed later. */
    readonly retryable: boolean,
    readonly status?: number,
    /** What the call is taken to have cost, when it may have been billed. */
    readonly usage?: Usage,
  ) {
    super(`${provider}: ${code}${status ? ` (HTTP ${status})` : ""}`);
  }
}

export type Usage = {
  inputTokens: number;
  outputTokens: number;
  model: string;
};

/** A model replied, and was paid for, but the reply can't be used. */
export class InvalidOutputError extends Error {
  override name = "InvalidOutputError";

  constructor(
    /** What was wrong, safe to send back to the model. */
    readonly issues: string,
    readonly usage: Usage,
  ) {
    super("The model's output did not fit what was asked for");
  }
}
