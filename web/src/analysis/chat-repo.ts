// Stored questions to the coach and their replies. Server only. Every query
// filters by the owner.
import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { chatExchanges } from "@/db/schema";
import type { ChatTurn } from "./providers/model";

/** More than a day allows, and enough to scroll back through. */
const SHOWN_EXCHANGES = 100;

const ofTake = (userId: string, takeId: string) =>
  and(eq(chatExchanges.takeId, takeId), eq(chatExchanges.userId, userId));

/** The take's answered questions as messages, oldest first. */
export async function listMessages(
  db: Db,
  userId: string,
  takeId: string,
  exchanges = SHOWN_EXCHANGES,
): Promise<ChatTurn[]> {
  const rows = await db
    .select({ question: chatExchanges.question, reply: chatExchanges.reply })
    .from(chatExchanges)
    .where(and(ofTake(userId, takeId), isNotNull(chatExchanges.reply)))
    .orderBy(desc(chatExchanges.seq))
    .limit(exchanges);
  return rows.reverse().flatMap(({ question, reply }) => [
    { role: "user" as const, text: question },
    { role: "model" as const, text: reply! },
  ]);
}

/** Whether a question is stored with no reply: under way, or lost mid-reply. */
export async function hasUnanswered(db: Db, userId: string, takeId: string) {
  const rows = await db
    .select({ id: chatExchanges.id })
    .from(chatExchanges)
    .where(and(ofTake(userId, takeId), isNull(chatExchanges.reply)))
    .limit(1);
  return rows.length > 0;
}

export async function addQuestion(
  db: Db,
  userId: string,
  takeId: string,
  question: string,
): Promise<string> {
  const [row] = await db
    .insert(chatExchanges)
    .values({ userId, takeId, question })
    .returning({ id: chatExchanges.id });
  return row!.id;
}

const ownExchange = (userId: string, id: string) =>
  and(eq(chatExchanges.id, id), eq(chatExchanges.userId, userId));

/**
 * Saves the reply to a question, or drops the question if there was none. Only
 * updates and deletes: a question deleted meanwhile stays deleted.
 */
export async function finishExchange(
  db: Db,
  userId: string,
  id: string,
  reply: string,
): Promise<void> {
  if (!reply.trim()) {
    await db.delete(chatExchanges).where(ownExchange(userId, id));
    return;
  }
  await db.update(chatExchanges).set({ reply }).where(ownExchange(userId, id));
}

export async function clearChat(db: Db, userId: string, takeId: string) {
  await db.delete(chatExchanges).where(ofTake(userId, takeId));
}
