import type { z } from "zod";
import { ProviderError, type ProviderName } from "./errors";

export type Fetch = typeof globalThis.fetch;

export async function send(
  provider: ProviderName,
  fetch: Fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      // A redirect would carry the key somewhere else.
      redirect: "error",
      signal: AbortSignal.any([
        AbortSignal.timeout(timeoutMs),
        ...(init.signal ? [init.signal] : []),
      ]),
    });
  } catch {
    throw new ProviderError(provider, "network", true);
  }
}

export const httpError = (provider: ProviderName, { status }: Response) =>
  new ProviderError(
    provider,
    "http",
    status === 408 || status === 429 || status >= 500,
    status,
  );

export async function readReply<T>(
  provider: ProviderName,
  response: Response,
  schema: z.ZodType<T>,
): Promise<T> {
  if (!response.ok) throw httpError(provider, response);
  const parsed = schema.safeParse(await response.json().catch(() => undefined));
  if (!parsed.success) throw new ProviderError(provider, "bad-response", false);
  return parsed.data;
}
