// The daily clean-up of analyses. Server only.
import { and, inArray, isNotNull, isNull, lt, not } from "drizzle-orm";
import type { Db } from "@/db/client";
import { analyses, analysisCharges } from "@/db/schema";
import { removeTranscripts } from "./jobs";
import type { Transcriber } from "./providers/transcriber";
import { ACTIVE_STATUSES } from "./repo";

/** Longer than any run takes. */
const STALLED_MS = 6 * 60 * 60_000;
/** Past the calendar month and the day that charges count towards. */
const KEEP_CHARGES_MS = 62 * 24 * 60 * 60_000;

/**
 * Marks lost runs failed so that their owners can retry them, deletes provider
 * transcripts still to be deleted, and drops ledger rows too old to count.
 * Runs whether or not analysis is switched on: it only deletes.
 */
export async function cleanUpAnalyses(deps: {
  db: Db;
  now(): Date;
  transcriber(): Transcriber;
}): Promise<{ transcriptsRemoved: number; transcriptsFailed: number }> {
  const { db } = deps;
  const now = deps.now();
  await db
    .update(analyses)
    .set({ status: "failed", errorCode: "stalled", updatedAt: now })
    .where(
      and(
        inArray(analyses.status, [...ACTIVE_STATUSES]),
        lt(analyses.updatedAt, new Date(now.getTime() - STALLED_MS)),
      ),
    );
  const { removed, failed } = await removeTranscripts(deps);
  await db
    .delete(analysisCharges)
    .where(
      and(
        lt(
          analysisCharges.createdAt,
          new Date(now.getTime() - KEEP_CHARGES_MS),
        ),
        not(
          and(
            isNotNull(analysisCharges.providerJobId),
            isNull(analysisCharges.jobRemovedAt),
          )!,
        ),
      ),
    );
  return { transcriptsRemoved: removed, transcriptsFailed: failed };
}
