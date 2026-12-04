// The private acoustic service (`acoustic/`). Server only.
import { z } from "zod";
import type { Acoustics } from "../types";
import type { Fetch } from "./http";

/** Longer than the service's own limits, shorter than the function's. */
const TIMEOUT_MS = 240_000;

/** Reads the audio at a signed URL and measures it. */
export type Acoustic = (audioUrl: string) => Promise<Acoustics>;

export type AcousticErrorCode =
  "undecodable" | "too-long" | "rejected" | "unavailable";

/** Never carries the request or the reply: the request holds a signed URL. */
export class AcousticError extends Error {
  override name = "AcousticError";

  constructor(
    readonly code: AcousticErrorCode,
    /** Whether the same call might succeed later. */
    readonly retryable: boolean,
    readonly status?: number,
  ) {
    super(`acoustic: ${code}${status ? ` (HTTP ${status})` : ""}`);
  }
}

const span = { startMs: z.number(), endMs: z.number() };

const acousticsSchema = z.object({
  durationMs: z.number().nonnegative(),
  pitch: z.object({
    medianHz: z.number(),
    rangeSemitones: z.number(),
    windows: z.array(z.object({ ...span, medianHz: z.number().nullable() })),
  }),
  loudness: z.object({
    meanDb: z.number(),
    rangeDb: z.number(),
    windows: z.array(z.object({ ...span, db: z.number() })),
    trailingOff: z.array(z.object(span)),
  }),
});

function refusal(status: number, body: unknown) {
  if (status >= 500) return new AcousticError("unavailable", true, status);
  const reason = (body as { error?: unknown } | null)?.error;
  const code =
    status === 422 && (reason === "undecodable" || reason === "too-long")
      ? reason
      : "rejected";
  return new AcousticError(code, false, status);
}

export function acousticFromEnv(
  env: Record<string, string | undefined> = process.env,
  fetch: Fetch = globalThis.fetch,
): Acoustic {
  const { ACOUSTIC_URL: base, ACOUSTIC_SECRET: secret } = env;
  if (!base) throw new Error("ACOUSTIC_URL is not set");
  if (!secret) throw new Error("ACOUSTIC_SECRET is not set");
  // Relative, so a path on the binding's address is kept.
  const endpoint = new URL("acoustic/analyze", base.replace(/\/?$/, "/"));

  return async (audioUrl) => {
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          authorization: `Bearer ${secret}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ url: audioUrl }),
        // A redirect would carry the secret somewhere else.
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new AcousticError("unavailable", true);
    }
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) throw refusal(response.status, body);
    const parsed = acousticsSchema.safeParse(body);
    if (!parsed.success) {
      throw new AcousticError("rejected", false, response.status);
    }
    return parsed.data;
  };
}
