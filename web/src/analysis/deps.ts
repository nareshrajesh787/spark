// The real database, store and providers. Server only.
import { getDb } from "@/db/client";
import { signedReadUrl } from "@/takes/storage";
import type { Deps } from "./pipeline";
import { acousticFromEnv } from "./providers/acoustic";
import { assemblyAiFromEnv } from "./providers/assemblyai";
import { geminiFromEnv } from "./providers/gemini";

export function liveDeps(): Deps {
  const { env } = process;
  return {
    db: getDb(),
    env,
    now: () => new Date(),
    signUrl: signedReadUrl,
    acoustic: () => acousticFromEnv(env),
    transcriber: () => assemblyAiFromEnv(env),
    languageModel: () => geminiFromEnv(env),
  };
}
