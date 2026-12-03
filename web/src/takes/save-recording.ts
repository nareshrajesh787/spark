// Getting a recording from the browser into a saved take. Client code.
import { upload } from "@vercel/blob/client";
import { unstable_rethrow } from "next/navigation";
import type { RecordedFile } from "@/recording/RecordPanel";
import { saveTake } from "./actions";
import { isTakeMimeType, MAX_TAKE_BYTES } from "./limits";
import { takePathname } from "./paths";

/** Larger files go up in parts, which are retried one by one. */
const MULTIPART_BYTES = 8 * 1024 * 1024;

/** A recording not yet saved, with how far saving it has got. */
export type PendingTake = RecordedFile & {
  takeId: string;
  /**
   * `unsure`: an upload failed, but may have arrived. `uploaded`: the file is
   * in the store, waiting to be saved.
   */
  stage: "new" | "unsure" | "uploaded";
};

export type SaveOutcome =
  | { ok: true }
  /** `error` is ready to show. Pass `next` back in to try again. */
  | { ok: false; error: string; next: PendingTake };

export const pendingTake = (file: RecordedFile): PendingTake => ({
  ...file,
  takeId: crypto.randomUUID(),
  stage: "new",
});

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
  }: {
    userId: string;
    talkId: string;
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

  const save = (takeId: string) =>
    saveTake({
      takeId,
      talkId,
      kind: "talk",
      blobPathname: takePathname(userId, takeId, mimeType),
      mimeType,
      durationMs,
    });
  const startOver = (): PendingTake => ({
    ...take,
    takeId: crypto.randomUUID(),
    stage: "new",
  });

  let current = take;
  if (current.stage === "unsure") {
    try {
      if ((await save(current.takeId)).ok) return { ok: true };
    } catch (error) {
      unstable_rethrow(error);
      return failed(
        "We couldn’t reach Spark. Your recording is still here. Try again.",
        current,
      );
    }
    current = startOver();
  }

  if (current.stage === "new") {
    try {
      await upload(takePathname(userId, current.takeId, mimeType), blob, {
        access: "private",
        // Required: inferred from the file name, it would often be wrong.
        contentType: mimeType,
        handleUploadUrl: "/api/takes/upload",
        multipart: blob.size > MULTIPART_BYTES,
        abortSignal: signal,
        onUploadProgress: ({ percentage }) => onProgress?.(percentage),
      });
    } catch {
      return failed(
        "The upload didn’t finish. Your recording is still here. Check your " +
          "connection and try again.",
        { ...current, stage: "unsure" },
      );
    }
    current = { ...current, stage: "uploaded" };
  }
  // Abandoned while uploading: the user chose not to keep it.
  if (signal?.aborted) return failed("Saving was cancelled.", current);

  try {
    const result = await save(current.takeId);
    if (result.ok) return { ok: true };
    // The server may have deleted the file, so it has to go up again.
    return failed(`${result.error} Your recording is still here.`, startOver());
  } catch (error) {
    unstable_rethrow(error);
    return failed(
      "Your recording uploaded, but we couldn’t save it yet. Try again.",
      current,
    );
  }
}
