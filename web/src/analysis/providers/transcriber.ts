import type { Transcript } from "../types";

export type Transcriber = {
  /** Starts a paid transcription of the audio at `audioUrl`; returns the job id. */
  submit(audioUrl: string): Promise<string>;
  poll(jobId: string): Promise<Transcript | "pending">;
  /** Deletes the transcript at the provider. Safe to repeat. */
  remove(jobId: string): Promise<void>;
};
