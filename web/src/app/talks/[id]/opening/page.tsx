import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { analysisEnabled } from "@/analysis/enabled";
import { allowanceLeft } from "@/analysis/limits";
import { listAnalysisStatuses } from "@/analysis/repo";
import { requireUser } from "@/auth/session";
import { emailStanding } from "@/auth/verification";
import { hasConsented } from "@/consent/repo";
import { getDb } from "@/db/client";
import { listOpenings, openingsLeft } from "@/takes/repo";
import { getTalk } from "@/talks/repo";
import { OpeningScreen } from "./OpeningScreen";

export const metadata: Metadata = { title: "Nail your opening · Spark" };

export default async function OpeningPage({
  params,
}: PageProps<"/talks/[id]/opening">) {
  const user = await requireUser();
  const db = getDb();
  // Null for anyone else's talk, so it can't be told apart from none.
  const talk = await getTalk(db, user.id, (await params).id);
  if (!talk) notFound();
  // Switched off, the browser is told nothing about analysis.
  const analysis = analysisEnabled(process.env);
  const attemptsLeft = await openingsLeft(db, user.id);
  const [attempts, consented, email, statuses, allowance] = await Promise.all([
    listOpenings(db, user.id, talk.id),
    hasConsented(db, user.id),
    emailStanding(db, user.id, process.env),
    analysis ? listAnalysisStatuses(db, user.id, talk.id) : undefined,
    analysis ? allowanceLeft(db, user.id, new Date()) : undefined,
  ]);

  // Chosen field by field: rows hold storage paths, which stay on the server.
  return (
    <OpeningScreen
      userId={user.id}
      analysisOn={analysis}
      consented={consented}
      attemptsLeft={attemptsLeft}
      allowance={allowance}
      {...((email === "asked" || email === "required") && {
        unverified: { address: user.email, required: email === "required" },
      })}
      talk={{ id: talk.id, title: talk.title, script: talk.script }}
      attempts={attempts.map((take) => ({
        id: take.id,
        durationMs: take.durationMs,
        createdAt: take.createdAt.toISOString(),
        ...(statuses && { analysis: statuses.get(take.id) ?? null }),
      }))}
    />
  );
}
