"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { logSafely } from "@/auth/log";
import { currentUser } from "@/auth/session";
import { getDb } from "@/db/client";
import { retryAnalysis, startAnalysis, type StartResult } from "./start";

export type RequestAnalysisResult = StartResult | { status: "signed-out" };

/**
 * Asks for the analysis of the signed-in user's take: starts it if it has no analysis, and
 * retries one that failed, was limited or went quiet. Never redirects: the talk
 * page may be holding an unsaved recording.
 */
export async function requestAnalysis(
  takeId: string,
): Promise<RequestAnalysisResult> {
  const user = await currentUser(await headers(), { keepCookies: true });
  if (!user) return { status: "signed-out" };
  // Arguments are whatever the request holds.
  if (typeof takeId !== "string") return { status: "not-found" };
  try {
    const db = getDb();
    const started = await startAnalysis(db, user.id, takeId);
    const result =
      started.status === "exists"
        ? await retryAnalysis(db, user.id, takeId)
        : started;
    revalidatePath("/talks/[id]", "page");
    revalidatePath("/practice");
    return result;
  } catch (error) {
    logSafely("error", "Starting the analysis failed", error);
    return { status: "failed" };
  }
}
