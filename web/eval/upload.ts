// A local recording, put where AssemblyAI can read it, as documented on
// 2026-12-04: https://www.assemblyai.com/docs/pre-recorded-audio/api-reference/files/upload
// The app never does this: its audio is read from our own store.
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { readReply, send, type Fetch } from "@/analysis/providers/http";

const URL = "https://api.assemblyai.com/v2/upload";
/** A twenty-minute take on a slow line. */
const TIMEOUT_MS = 300_000;

const uploadedSchema = z.object({ upload_url: z.string().min(1) });

export async function uploadToAssemblyAi(
  path: string,
  apiKey: string,
  fetch: Fetch = globalThis.fetch,
): Promise<string> {
  const response = await send(
    "assemblyai",
    fetch,
    URL,
    {
      method: "POST",
      headers: {
        authorization: apiKey,
        "content-type": "application/octet-stream",
      },
      body: await readFile(path),
    },
    TIMEOUT_MS,
  );
  return (await readReply("assemblyai", response, uploadedSchema)).upload_url;
}
