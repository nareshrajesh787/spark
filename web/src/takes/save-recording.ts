// Getting a recording from the browser into a saved take. Client code.
import { upload } from "@vercel/blob/client";
import { unstable_rethrow } from "next/navigation";
import type { RecordedFile } from "@/recording/RecordPanel";
import { discardUpload, saveTake, uploadAllowance } from "./actions";
import { isTakeMimeType, MAX_TAKE_BYTES } from "./limits";
import { takePathname } from "./paths";

/** Larger files go up in parts, which are retried one by one. */
const MULTIPART_BYTES = 8 * 1024 * 1024;

/** A recording not yet saved, with how far saving it has got. */
export type PendingTake = RecordedFile & {
  takeId: string;
  /**
   * `practice`: an answer to a predicted question, or a session. `opening`: an
   * attempt at a talk's first seconds.
   */
  kind: "talk" | "practice" | "opening";
  /** For a practice session, its entry in the library. */
  promptId?: string;
  /**
   * `unsure`: an upload failed, but may have arrived. `uploaded`: the file is
   * in the store, waiting to be saved.
   */
  stage: "new" | "unsure" | "uploaded";
};

export type SaveOutcome =
  | { ok: true }
  /** `error` is ready to show. Pass `next` back in to try again. */
  | { ok: false; error: string; next: PendingTake; signedOut?: true };

export const pendingTake = (
  file: RecordedFile,
  kind: PendingTake["kind"] = "talk",
  promptId?: string,
): PendingTake => ({
  ...file,
  kind,
  ...(promptId && { promptId }),
  takeId: crypto.randomUUID(),
  stage: "new",
});

/**
 * Deletes whatever a take given up on may have left in the store. Best effort,
 * and never waited for.
 */
export function discardPending(take: PendingTake | null): void {
  if (!take || take.stage === "new") return;
  discardUpload(take.takeId, take.mimeType).catch(() => {});
}

/** Why this file can't be stored at all, or null. */
export function tooLargeMessage(blob: Blob): string | null {
  if (blob.size <= MAX_TAKE_BYTES) return null;
  const mb = (bytes: number) => Math.ceil(bytes / (1024 * 1024));
  return (
    `This recording is ${mb(blob.size)} MB. The limit is ` +
    `${mb(MAX_TAKE_BYTES)} MB. Record again, or choose a smaller file.`
  );
}

/**
 * Uploads the recording to private storage and saves it as a take of the talk.
 * It never uploads twice what has arrived, and never reuses the name of an
 * upload that can't be saved, since the store refuses to overwrite.
 */
export async function saveRecording(
  take: PendingTake,
  {
    userId,
    talkId,
    onProgress,
    signal,
    onSaved,
  }: {
    userId: string;
    /** Null for a practice session. */
    talkId: string | null;
    /** Told the id it was saved under, which may not be the one it came with. */
    onSaved?: (takeId: string) => void;
    onProgress?: (percentage: number) => void;
    signal?: AbortSignal;
  },
): Promise<SaveOutcome> {
  const failed = (error: string, next: PendingTake): SaveOutcome => ({
    ok: false,
    error,
    next,
  });
  const tooLarge = tooLargeMessage(take.blob);
  if (tooLarge) return failed(tooLarge, take);
  const { mimeType, durationMs, blob } = take;
  if (!isTakeMimeType(mimeType)) {
    return failed("Spark can’t store this kind of audio file.", take);
  }

  const save = async (takeId: string) => {
    const result = await saveTake({
      takeId,
      talkId,
      kind: take.kind,
      blobPathname: takePathname(userId, takeId, mimeType),
      mimeType,
      durationMs,
      ...(take.promptId && { promptId: take.promptId }),
    });
    if (result.ok) onSaved?.(result.takeId);
    return result;
  };
  /** Gives up this take's name, along with anything stored under it. */
  const startOver = (from: PendingTake): PendingTake => {
    discardPending({ ...from, stage: "unsure" });
    return { ...take, takeId: crypto.randomUUID(), stage: "new" };
  };
  /** Nothing is wrong with the take, so it stays as it is. */
  const signedOut = (error: string, next: PendingTake): SaveOutcome => ({
    ok: false,
    signedOut: true,
    error,
    next,
  });

  let current = take;
  if (current.stage === "unsure") {
    try {
      const result = await save(current.takeId);
      if (result.ok) return { ok: true };
      if (result.signedOut) return signedOut(result.error, current);
    } catch (error) {
      unstable_rethrow(error);
      return failed(
        "We couldn’t reach Spark. Your recording is still here. Try again.",
        current,
      );
    }
    current = startOver(current);
  }

  if (current.stage === "new") {
    try {
      await upload(takePathname(userId, current.takeId, mimeType), blob, {
        access: "private",
        // Required: inferred from the file name, it would often be wrong.
        contentType: mimeType,
        handleUploadUrl: "/api/takes/upload",
        multipart: blob.size > MULTIPART_BYTES,
        // The upload is allowed only if this much space is free.
        clientPayload: JSON.stringify({ bytes: blob.size }),
        abortSignal: signal,
        onUploadProgress: ({ percentage }) => onProgress?.(percentage),
      });
    } catch {
      const unsure: PendingTake = { ...current, stage: "unsure" };
      // The reply may have been lost, or the upload refused for being signed
      // out or over a limit; saving, then asking, tells which.
      if (!signal?.aborted) {
        try {
          const result = await save(unsure.takeId);
          if (result.ok) return { ok: true };
          if (result.signedOut) return signedOut(result.error, unsure);
          const { message } = await uploadAllowance(blob.size);
          if (message) return failed(message, unsure);
        } catch (error) {
          unstable_rethrow(error);
        }
      }
      return failed(
        "The upload didn’t finish. Your recording is still here. Check your " +
          "connection and try again.",
        unsure,
      );
    }
    current = { ...current, stage: "uploaded" };
  }
  // Abandoned while uploading: the user chose not to keep it.
  if (signal?.aborted) return failed("Saving was cancelled.", current);

  try {
    const result = await save(current.takeId);
    if (result.ok) return { ok: true };
    if (result.signedOut) return signedOut(result.error, current);
    // The server may have deleted the file, so it has to go up again.
    return failed(
      `${result.error} Your recording is still here.`,
      startOver(current),
    );
  } catch (error) {
    unstable_rethrow(error);
    return failed(
      "Your recording uploaded, but we couldn’t save it yet. Try again.",
      current,
    );
  }
}
