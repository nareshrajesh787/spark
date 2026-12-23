import { liveDeps } from "@/analysis/deps";
import { analysisEnabled } from "@/analysis/enabled";
import { monthlyCapUsd, reserveCall, settleCall } from "@/analysis/limits";
import { InvalidOutputError, ProviderError } from "@/analysis/providers/errors";
import { meter } from "@/analysis/providers/model";
import { modelCostUsd } from "@/analysis/providers/pricing";
import {
  missingForQuestions,
  predictQuestions,
  worstQuestionsCostUsd,
} from "@/analysis/questions";
import { saveQuestions } from "@/analysis/questions-repo";
import { logSafely } from "@/auth/log";
import { currentUser } from "@/auth/session";
import { emailStanding } from "@/auth/verification";
import { getDb } from "@/db/client";
import { sameOrigin } from "@/security/same-origin";
import { getTalk } from "@/talks/repo";

/** Over the model call's time limit, so that it can still save and settle. */
export const maxDuration = 150;

const PRIVATE_HEADERS = { "cache-control": "private, no-store" };

const empty = (status: number) =>
  new Response(null, { status, headers: PRIVATE_HEADERS });

/**
 * Predicts the questions for the owner's talk, replacing any it had. Anything
 * else gets the same empty refusal whether or not the talk exists.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  // Switched off, there is nothing here to be found.
  if (!analysisEnabled(process.env)) return empty(404);
  if (!sameOrigin(request)) return empty(403);
  try {
    // Behind a screen that may hold an unsaved recording: no cookie changes.
    const user = await currentUser(request.headers, { keepCookies: true });
    if (!user) return empty(401);
    const db = getDb();
    const talk = await getTalk(db, user.id, (await params).id);
    if (!talk) return empty(404);
    if (missingForQuestions(talk).length) return empty(409);
    if ((await emailStanding(db, user.id, process.env)) === "required") {
      return Response.json(
        { code: "email-unverified" },
        { status: 403, headers: PRIVATE_HEADERS },
      );
    }

    // Before reserving: without a key there is no call to pay for.
    const { model, calls } = meter(liveDeps().languageModel());
    const input = {
      talk,
      script: talk.script,
      audience: talk.audience,
      goals: talk.goals,
    };
    const worstCaseUsd = worstQuestionsCostUsd(input, process.env.GEMINI_MODEL);
    const reserved = await reserveCall(db, {
      userId: user.id,
      kind: "questions",
      worstCaseUsd,
      now: new Date(),
      capUsd: monthlyCapUsd(process.env),
    });
    if (!reserved.ok) {
      const { code, retryAfter } = reserved;
      return Response.json(
        { code, retryAfter },
        { status: 429, headers: PRIVATE_HEADERS },
      );
    }

    let questions;
    /** The provider answered with an HTTP error. */
    let refused = false;
    try {
      questions = await predictQuestions(model, input);
    } catch (error) {
      if (
        !(error instanceof InvalidOutputError) &&
        !(error instanceof ProviderError)
      ) {
        throw error;
      }
      refused = error instanceof ProviderError && error.status !== undefined;
      // The name only: a reply can quote the talk.
      logSafely("error", "Predicting questions failed", error);
      return empty(502);
    } finally {
      // Once. An HTTP error that reports no usage billed nothing; otherwise,
      // without usage, the most it may have cost is charged.
      const cost = calls[0]
        ? modelCostUsd(calls[0])
        : refused
          ? 0
          : worstCaseUsd;
      try {
        await settleCall(db, reserved.chargeId, cost);
      } catch (error) {
        // Unsettled, the reservation stays counted. The name only, as below.
        logSafely("error", "Settling a questions charge failed", error);
      }
    }

    try {
      await saveQuestions(db, user.id, talk.id, questions);
    } catch (error) {
      // Deleted while the model was thinking.
      if (!(await getTalk(db, user.id, talk.id))) return empty(404);
      throw error;
    }
    return Response.json({ questions }, { headers: PRIVATE_HEADERS });
  } catch (error) {
    // The name only: a database error can quote the questions.
    logSafely("error", "The questions request failed", error);
    return empty(500);
  }
}
