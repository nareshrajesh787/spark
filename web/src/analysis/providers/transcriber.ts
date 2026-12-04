import type { Transcript } from "../types";

export type Transcribed = Transcript & {
  /** The length of the audio as the provider heard it, which it may bill. */
  audioDurationMs?: number;
};

export type Transcriber = {
  /**
   * Starts a paid transcription of the audio at `audioUrl`, going no further
   * into it than `endAtMs`; returns the job id.
   */
  submit(audioUrl: string, options?: { endAtMs?: number }): Promise<string>;
  poll(jobId: string): Promise<Transcribed | "pending">;
  /** Deletes the transcript at the provider. Safe to repeat. */
  remove(jobId: string): Promise<void>;
};
