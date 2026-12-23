import type { Metadata } from "next";
import { analysisEnabled } from "@/analysis/enabled";
import { allowanceLeft } from "@/analysis/limits";
import { requireUser } from "@/auth/session";
import { emailStanding } from "@/auth/verification";
import { hasConsented } from "@/consent/repo";
import { getDb } from "@/db/client";
import { listSessions, loadHabit } from "@/practice/repo";
import { loadPoints } from "@/profile/repo";
import { PracticeScreen } from "./PracticeScreen";

export const metadata: Metadata = { title: "Practice · Spark" };

export default async function PracticePage({
  searchParams,
}: PageProps<"/practice">) {
  const { drill } = await searchParams;
  const user = await requireUser();
  const db = getDb();
  // Switched off, the browser is told nothing about analysis.
  const analysis = analysisEnabled(process.env);
  const [sessions, records, points, consented, email, allowance] =
    await Promise.all([
      listSessions(db, user.id),
      loadHabit(db, user.id),
      loadPoints(db, user.id),
      hasConsented(db, user.id),
      emailStanding(db, user.id, process.env),
      analysis ? allowanceLeft(db, user.id, new Date()) : undefined,
    ]);

  return (
    <PracticeScreen
      userId={user.id}
      analysisOn={analysis}
      drill={typeof drill === "string" ? drill : undefined}
      consented={consented}
      allowance={allowance}
      {...((email === "asked" || email === "required") && {
        unverified: { address: user.email, required: email === "required" },
      })}
      points={points}
      records={records}
      sessions={sessions.map((session) => ({
        id: session.id,
        durationMs: session.durationMs,
        createdAt: session.createdAt.toISOString(),
        promptId: session.promptId,
        ...(analysis && { analysis: session.analysis }),
      }))}
    />
  );
}
