// A take ready to be analysed, with stand-ins for everything outside. Tests only.
import { eq } from "drizzle-orm";
import { vi } from "vitest";
import { recordConsent } from "@/consent/repo";
import type { Db } from "@/db/client";
import { analyses, analysisCharges, takes, talks } from "@/db/schema";
import { seedUsers } from "@/takes/testing";
import type { Deps, Ref } from "./pipeline";
import { fakeModel, fakeTranscriber } from "./providers/fake";
import { startAnalysis } from "./start";
import { goodAcoustics, makeWords } from "./testing";

export const SIGNED_URL =
  "https://teststore.private.blob.vercel-storage.com/a?signature=secret";

export const SCRIPT = "The secret script about rivers and their banks.";

export async function addTake(
  db: Db,
  userId: string,
  change: Partial<typeof takes.$inferInsert> = {},
) {
  const [talk] = await db
    .insert(talks)
    .values({
      userId,
      title: "Rivers",
      audience: "Classmates",
      script: SCRIPT,
    })
    .returning();
  const id = crypto.randomUUID();
  const [take] = await db
    .insert(takes)
    .values({
      id,
      userId,
      talkId: talk!.id,
      kind: "talk",
      blobPathname: `users/${userId}/takes/${id}.webm`,
      mimeType: "audio/webm",
      durationMs: 60_000,
      ...change,
    })
    .returning();
  // A take can only be saved by someone who has agreed.
  await recordConsent(db, userId, new Date("2026-12-01T00:00:00Z"));
  return { talk: talk!, take: take! };
}

export function fakeDeps(db: Db) {
  const transcriber = fakeTranscriber({ words: makeWords(145) });
  const model = fakeModel();
  const clock = { now: new Date("2026-12-10T12:00:00Z") };
  const env: Record<string, string | undefined> = { ANALYSIS_ENABLED: "true" };
  const acoustic = vi.fn(async (url: string) => {
    void url;
    return goodAcoustics();
  });
  const signUrl = vi.fn(async (pathname: string) => {
    void pathname;
    return SIGNED_URL;
  });
  const deps = {
    db,
    env,
    now: () => clock.now,
    signUrl,
    acoustic: () => acoustic,
    transcriber: () => transcriber,
    languageModel: () => model,
  } satisfies Deps;
  return { deps, transcriber, model, acoustic, signUrl, env, clock };
}

export type Fakes = ReturnType<typeof fakeDeps>;

/** Starts an analysis without running it, and returns what the run was given. */
export async function start(fakes: Fakes, userId: string, takeId: string) {
  let ref: Ref | undefined;
  const result = await startAnalysis(fakes.deps.db, userId, takeId, {
    env: fakes.env,
    now: fakes.deps.now,
    launch: async (given) => void (ref = given),
  });
  return { result, ref: ref! };
}

export async function seedTake(fakes: Fakes, userId = "user-a") {
  await seedUsers(fakes.deps.db, userId);
  const made = await addTake(fakes.deps.db, userId);
  return { ...made, ...(await start(fakes, userId, made.take.id)) };
}

export const analysisOf = async (db: Db, takeId: string) =>
  (await db.select().from(analyses).where(eq(analyses.takeId, takeId)))[0];

export const charges = (db: Db) => db.select().from(analysisCharges);
