import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { analysisEnabled } from "@/analysis/enabled";
import { allowanceLeft } from "@/analysis/limits";
import { findQuestions } from "@/analysis/questions-repo";
import {
  getProgression,
  hasAnalyses,
  listAnalysisStatuses,
} from "@/analysis/repo";
import { requireUser } from "@/auth/session";
import { emailStanding } from "@/auth/verification";
import { hasConsented } from "@/consent/repo";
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
  // Switched off, the browser is told nothing about analysis.
  const [takes, consented, email, analysed] = await Promise.all([
    listTakes(db, user.id, talk.id),
    hasConsented(db, user.id),
    emailStanding(db, user.id, process.env),
    analysisEnabled(process.env)
      ? Promise.all([
          listAnalysisStatuses(db, user.id, talk.id),
          hasAnalyses(db, user.id),
          findQuestions(db, user.id, talk.id),
          getProgression(db, user.id, talk.id),
          allowanceLeft(db, user.id, new Date()),
        ]).then(([statuses, used, questions, progression, allowance]) => ({
          allowance,
          statuses,
          used,
          questions,
          progression,
        }))
      : null,
  ]);

  // Chosen field by field: rows hold storage paths, which stay on the server.
  return (
    <TalkScreen
      userId={user.id}
      consented={consented}
      {...((email === "asked" || email === "required") && {
        unverified: { address: user.email, required: email === "required" },
      })}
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
          allowance: analysed.allowance,
          questions: analysed.questions,
          fixTitles: analysed.progression?.fixTitles ?? [],
        },
      })}
    />
  );
}
