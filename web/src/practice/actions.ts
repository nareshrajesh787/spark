"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { logSafely } from "@/auth/log";
import { currentUser, SIGNED_OUT } from "@/auth/session";
import { getDb } from "@/db/client";
import { saveWeeklyGoal } from "./repo";

const goalSchema = z.int().min(1).max(7);

/** Sets how many days a week the signed-in user means to practise. */
export async function setWeeklyGoal(goal: number): Promise<{ error?: string }> {
  // As in `saveTake`: the page may be holding an unsaved recording.
  const user = await currentUser(await headers(), { keepCookies: true });
  if (!user) return { error: SIGNED_OUT };
  const parsed = goalSchema.safeParse(goal);
  if (!parsed.success) return { error: "Choose from 1 to 7 days." };
  try {
    await saveWeeklyGoal(getDb(), user.id, parsed.data);
  } catch (error) {
    logSafely("error", "Saving the weekly goal failed", error);
    return { error: "We couldn’t save your goal. Try again." };
  }
  revalidatePath("/practice");
  revalidatePath("/dashboard");
  return {};
}
