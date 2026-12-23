import type { Metadata } from "next";
import { analysisEnabled } from "@/analysis/enabled";
import { allowanceLeft } from "@/analysis/limits";
import { requireUser } from "@/auth/session";
import { emailStanding } from "@/auth/verification";
import { hasConsented } from "@/consent/repo";
import { getDb } from "@/db/client";
import { findWelcome } from "@/practice/repo";
import { loadPoints } from "@/profile/repo";
import { WelcomeScreen } from "./WelcomeScreen";

export const metadata: Metadata = { title: "Welcome · Spark" };

/** Where sign-up leads. Nothing sends an existing account here. */
export default async function WelcomePage() {
  const user = await requireUser();
  const db = getDb();
  const analysis = analysisEnabled(process.env);
  const [take, points, consented, email, allowance] = await Promise.all([
    findWelcome(db, user.id),
    loadPoints(db, user.id),
    hasConsented(db, user.id),
    emailStanding(db, user.id, process.env),
    analysis ? allowanceLeft(db, user.id, new Date()) : undefined,
  ]);

  return (
    <WelcomeScreen
      userId={user.id}
      analysisOn={analysis}
      consented={consented}
      allowance={allowance}
      {...((email === "asked" || email === "required") && {
        unverified: { address: user.email, required: email === "required" },
      })}
      points={points}
      take={
        take && {
          id: take.id,
          durationMs: take.durationMs,
          createdAt: take.createdAt.toISOString(),
          // Switched off, the browser is told nothing about analysis.
          ...(analysis && { analysis: take.analysis }),
        }
      }
    />
  );
}
