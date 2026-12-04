// Spends the signed-in account's analyses for the day, so that the next take
// meets the limit. In the harness copy with `HARNESS_ANALYSIS=true` only.
import "../../../guard";
import { headers } from "next/headers";
import { DAILY_ANALYSES } from "@/analysis/allowance";
import { currentUser } from "@/auth/session";
import { getDb } from "@/db/client";
import { analysisCharges } from "@/db/schema";

export async function POST() {
  const user = await currentUser(await headers());
  if (!user) return new Response(null, { status: 401 });
  await getDb()
    .insert(analysisCharges)
    .values(
      Array.from({ length: DAILY_ANALYSES }, () => ({
        id: crypto.randomUUID(),
        analysisId: crypto.randomUUID(),
        takeId: crypto.randomUUID(),
        userId: user.id,
        reservedUsd: 0,
        settled: true,
      })),
    );
  return new Response(null, { status: 204 });
}
