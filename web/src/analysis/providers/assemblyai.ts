// AssemblyAI's pre-recorded API, as documented on 2026-12-03:
// https://www.assemblyai.com/docs/pre-recorded-audio/api-reference/transcripts/submit
import { z } from "zod";
import { ProviderError } from "./errors";
import { httpError, readReply, send, type Fetch } from "./http";
import type { Transcriber } from "./transcriber";

const BASE = "https://api.assemblyai.com/v2/transcript";
const TIMEOUT_MS = 30_000;

export const DEFAULT_ASSEMBLYAI_MODEL = "assemblyai-stt-3-7";
/** Takes the languages the default model doesn't. */
const FALLBACK_MODEL = "universal-2";

const submittedSchema = z.object({ id: z.string().min(1) });

const transcriptSchema = z.discriminatedUnion("status", [
  z.object({ status: z.enum(["queued", "processing"]) }),
  z.object({ status: z.literal("error") }),
  z.object({
    status: z.literal("completed"),
    language_code: z.string().nullish(),
    /** Whole seconds, of the file. */
    audio_duration: z.number().nonnegative().nullish(),
    words: z
      .array(
        z.object({
          text: z.string(),
          start: z.number(),
          end: z.number(),
          confidence: z.number(),
        }),
      )
      .nullish(),
  }),
]);

export function createAssemblyAi({
  apiKey,
  model,
  fetch = globalThis.fetch,
}: {
  apiKey: string;
  /** Replaces the default model and its fallback. */
  model?: string;
  fetch?: Fetch;
}): Transcriber {
  const call = (url: string, init: RequestInit = {}) =>
    send(
      "assemblyai",
      fetch,
      url,
      {
        ...init,
        headers: { authorization: apiKey, "content-type": "application/json" },
      },
      TIMEOUT_MS,
    );
  const jobUrl = (jobId: string) => `${BASE}/${encodeURIComponent(jobId)}`;

  return {
    async submit(audioUrl, { endAtMs } = {}) {
      try {
        const response = await call(BASE, {
          method: "POST",
          body: JSON.stringify({
            audio_url: audioUrl,
            // Bills no more than this, however long the file turns out to be:
            // https://www.assemblyai.com/docs/billing-and-pricing
            ...(endAtMs !== undefined && { audio_end_at: Math.ceil(endAtMs) }),
            speech_models: model
              ? [model]
              : [DEFAULT_ASSEMBLYAI_MODEL, FALLBACK_MODEL],
            // Fillers are what Spark measures.
            disfluencies: true,
            speaker_labels: false,
            language_detection: true,
            // By default, silence fails the job; it should come back empty.
            language_detection_options: {
              on_no_speech_detected: "fallback",
              fallback_language: "en",
            },
          }),
        });
        return (await readReply("assemblyai", response, submittedSchema)).id;
      } catch (error) {
        // The job may exist already, and a repeat would pay for it again.
        if (
          error instanceof ProviderError &&
          (error.code === "network" || (error.status ?? 0) >= 500)
        ) {
          throw new ProviderError(
            "assemblyai",
            error.code,
            false,
            error.status,
          );
        }
        throw error;
      }
    },

    async poll(jobId) {
      const job = await readReply(
        "assemblyai",
        await call(jobUrl(jobId)),
        transcriptSchema,
      );
      if (job.status === "error") {
        throw new ProviderError("assemblyai", "transcription-failed", false);
      }
      if (job.status !== "completed") return "pending";
      return {
        providerJobId: jobId,
        ...(job.audio_duration != null && {
          audioDurationMs: job.audio_duration * 1000,
        }),
        language: job.language_code ?? "en",
        words: (job.words ?? []).map(({ text, start, end, confidence }) => ({
          text,
          startMs: start,
          endMs: end,
          confidence,
        })),
      };
    },

    async remove(jobId) {
      const response = await call(jobUrl(jobId), { method: "DELETE" });
      if (!response.ok && response.status !== 404) {
        throw httpError("assemblyai", response);
      }
    },
  };
}

export function assemblyAiFromEnv(
  env: Record<string, string | undefined> = process.env,
  fetch?: Fetch,
): Transcriber {
  if (!env.ASSEMBLYAI_API_KEY) throw new Error("ASSEMBLYAI_API_KEY is not set");
  return createAssemblyAi({
    apiKey: env.ASSEMBLYAI_API_KEY,
    model: env.ASSEMBLYAI_MODEL || undefined,
    fetch,
  });
}
