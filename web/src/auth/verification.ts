// Where an account stands on confirming its email address. Server only.
import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { account, mustVerifyEmail, user } from "@/db/schema";
import { mailConfig } from "@/mail/send";

/**
 * `off`: mail isn't set up, so no one is asked. `asked`: an account made before
 * it was, which is not held to it. `required`: no analysis until verified.
 */
export type EmailStanding = "off" | "verified" | "asked" | "required";

export async function emailStanding(
  db: Db,
  userId: string,
  env: Record<string, string | undefined>,
): Promise<EmailStanding> {
  if (!mailConfig(env)) return "off";
  const [found] = await db
    .select({
      verified: user.emailVerified,
      google: account.id,
      required: mustVerifyEmail.userId,
    })
    .from(user)
    .leftJoin(
      account,
      and(eq(account.userId, user.id), eq(account.providerId, "google")),
    )
    .leftJoin(mustVerifyEmail, eq(mustVerifyEmail.userId, user.id))
    .where(eq(user.id, userId));
  if (found?.verified || found?.google) return "verified";
  return found?.required ? "required" : "asked";
}
