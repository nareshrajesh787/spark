import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { analysisEnabled } from "@/analysis/enabled";
import { latestFixTitles } from "@/analysis/latest-fixes";
import { findQuestions } from "@/analysis/questions-repo";
import {
  getProgression,
  hasAnalyses,
  listAnalysisStatuses,
} from "@/analysis/repo";
import { requireUser } from "@/auth/session";
import { getDb } from "@/db/client";
import { listTakes } from "@/takes/repo";
import { getTalk } from "@/talks/repo";
import { TalkScreen } from "./TalkScreen";

export const metadata: Metadata = { title: "Your talk · Spark" };

export default async function TalkPage({ params }: PageProps<"/talks/[id]">) {
  const user = await requireUser();
  const db = getDb();
  // Null for anyone else's talk, so it can't be told apart from none.
  const talk = await getTalk(db, user.id, (await params).id);
  if (!talk) notFound();
  const takes = await listTakes(db, user.id, talk.id);
  // Switched off, the browser is told nothing about analysis.
  const analysed = analysisEnabled(process.env)
    ? {
        statuses: await listAnalysisStatuses(db, user.id, talk.id),
        used: await hasAnalyses(db, user.id),
        questions: await findQuestions(db, user.id, talk.id),
        progression: await getProgression(db, user.id, talk.id),
        fixTitles: await latestFixTitles(db, user.id, talk.id),
      }
    : null;

  // Chosen field by field: rows hold storage paths, which stay on the server.
  return (
    <TalkScreen
      userId={user.id}
      talk={{
        id: talk.id,
        title: talk.title,
        type: talk.type,
        description: talk.description,
        audience: talk.audience,
        script: talk.script,
        goals: talk.goals,
        timeLimitMinSec: talk.timeLimitMinSec,
        timeLimitMaxSec: talk.timeLimitMaxSec,
        talkDate: talk.talkDate,
        hasQa: talk.hasQa,
      }}
      takes={takes.map((take) => ({
        id: take.id,
        durationMs: take.durationMs,
        createdAt: take.createdAt.toISOString(),
        ...(take.kind === "practice" && { practice: true }),
        ...(analysed && { analysis: analysed.statuses.get(take.id) ?? null }),
      }))}
      wrapUp={{
        rating: talk.wrapUpRating,
        note: talk.wrapUpNote ?? "",
        progression: analysed?.progression ?? null,
      }}
      {...(analysed && {
        analysis: {
          used: analysed.used,
          questions: analysed.questions,
          fixTitles: analysed.fixTitles,
        },
      })}
    />
  );
}
