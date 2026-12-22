import { after } from "next/server";
import { z } from "zod";
import { CHAT_MESSAGE_MAX } from "@/analysis/allowance";
import {
  chatRequest,
  HISTORY_EXCHANGES,
  isAnswerable,
  relayReply,
  worstChatCostUsd,
} from "@/analysis/chat";
import {
  addQuestion,
  clearChat,
  hasUnanswered,
  listMessages,
} from "@/analysis/chat-repo";
import { liveDeps } from "@/analysis/deps";
import { analysisEnabled } from "@/analysis/enabled";
import { monthlyCapUsd, reserveCall, settleCall } from "@/analysis/limits";
import { findAnalysis } from "@/analysis/repo";
import { logSafely } from "@/auth/log";
import { currentUser } from "@/auth/session";
import { getDb, type Db } from "@/db/client";
import { sameOrigin } from "@/security/same-origin";
import { getTake } from "@/takes/repo";

export const maxDuration = 60;

const PRIVATE_HEADERS = { "cache-control": "private, no-store" };

const empty = (status: number) =>
  new Response(null, { status, headers: PRIVATE_HEADERS });

const bodySchema = z.object({
  message: z.string().trim().min(1).max(CHAT_MESSAGE_MAX),
});

type Context = { params: Promise<{ id: string }> };
type Owned = { db: Db; userId: string; takeId: string };

/**
 * Runs `work` for the signed-in owner of the take. Anything else gets the same
 * empty refusal whether or not the take exists.
 */
async function forOwner(
  request: Request,
  { params }: Context,
  work: (owned: Owned) => Promise<Response>,
): Promise<Response> {
  // Switched off, nothing about the coach is there to be found.
  if (!analysisEnabled(process.env)) return empty(404);
  if (request.method !== "GET" && !sameOrigin(request)) return empty(403);
  try {
    // Behind a screen that may hold an unsaved recording: no cookie changes.
    const user = await currentUser(request.headers, { keepCookies: true });
    if (!user) return empty(401);
    const db = getDb();
    const take = await getTake(db, user.id, (await params).id);
    if (!take) return empty(404);
    return await work({ db, userId: user.id, takeId: take.id });
  } catch (error) {
    // The name only: a database error can quote what was asked.
    logSafely("error", "The chat request failed", error);
    return empty(500);
  }
}

export function GET(request: Request, context: Context) {
  return forOwner(request, context, async ({ db, userId, takeId }) =>
    Response.json(
      {
        messages: await listMessages(db, userId, takeId),
        // Not shown, but there to be cleared.
        unanswered: await hasUnanswered(db, userId, takeId),
      },
      { headers: PRIVATE_HEADERS },
    ),
  );
}

export function DELETE(request: Request, context: Context) {
  return forOwner(request, context, async ({ db, userId, takeId }) => {
    await clearChat(db, userId, takeId);
    return empty(204);
  });
}

/** Asks the coach, streaming the reply as plain text. */
export function POST(request: Request, context: Context) {
  return forOwner(request, context, async ({ db, userId, takeId }) => {
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return empty(400);
    const { message } = body.data;
    const analysis = await findAnalysis(db, userId, takeId);
    if (!analysis || !isAnswerable(analysis)) return empty(409);

    // Before reserving: without a key there is no call to pay for.
    const model = liveDeps().languageModel();
    const history = await listMessages(db, userId, takeId, HISTORY_EXCHANGES);
    const stop = new AbortController();
    const asked = {
      ...chatRequest(analysis, history, message),
      signal: stop.signal,
    };

    const worstCaseUsd = worstChatCostUsd(asked, process.env.GEMINI_MODEL);
    const reserved = await reserveCall(db, {
      userId,
      kind: "chat",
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
    let exchangeId: string;
    try {
      exchangeId = await addQuestion(db, userId, takeId, message);
    } catch (error) {
      // Nothing was asked, so nothing was billed.
      await settleCall(db, reserved.chargeId, 0);
      throw error;
    }

    const leave = () => stop.abort();
    if (request.signal.aborted) leave();
    else request.signal.addEventListener("abort", leave);
    const { body: reply, done } = relayReply({
      db,
      userId,
      chargeId: reserved.chargeId,
      reservedUsd: worstCaseUsd,
      exchangeId,
      reply: model.stream(asked),
      stop,
    });
    // Saving and settling still happen if the browser has gone.
    after(() => done);
    return new Response(reply, {
      headers: {
        ...PRIVATE_HEADERS,
        "content-type": "text/plain; charset=utf-8",
        "x-content-type-options": "nosniff",
      },
    });
  });
}
