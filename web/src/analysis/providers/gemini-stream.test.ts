// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { ProviderError } from "./errors";
import { createGemini } from "./gemini";

const recorded = readFileSync(
  new URL("./fixtures/gemini-streamed.sse", import.meta.url),
  "utf8",
);

/** The text as a body that arrives a few bytes at a time. */
const sse = (text: string, size = 17) => {
  const bytes = new TextEncoder().encode(text);
  let at = 0;
  return new Response(
    new ReadableStream({
      pull(controller) {
        if (at >= bytes.length) return controller.close();
        controller.enqueue(bytes.slice(at, (at += size)));
      },
    }),
  );
};

const request = {
  system: "Rules.",
  user: "Now?",
  history: [
    { role: "user" as const, text: "Before?" },
    { role: "model" as const, text: "Yes." },
  ],
};

const streamOf = (response: Response) => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => response);
  return {
    fetch,
    stream: createGemini({ apiKey: "key", fetch }).stream(request),
  };
};

const collect = async (stream: AsyncIterable<string>) => {
  const chunks: string[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks;
};

describe("gemini stream", () => {
  it("sends the history as steps, unstored, and gives the reply's text", async () => {
    const { fetch, stream } = streamOf(sse(recorded));

    expect(stream.usage).toBeUndefined();
    expect(await collect(stream)).toEqual([
      "Slow down before ",
      "the ask [0:40–0:52].",
    ]);
    // Thinking is billed as output.
    expect(stream.usage).toEqual({
      model: "gemini-3.5-flash-lite",
      inputTokens: 11,
      outputTokens: 335,
    });

    const [, init] = fetch.mock.calls[0]!;
    expect(init!.redirect).toBe("error");
    expect(JSON.parse(init!.body as string)).toEqual({
      model: "gemini-3.5-flash-lite",
      system_instruction: "Rules.",
      input: [
        { type: "user_input", content: [{ type: "text", text: "Before?" }] },
        { type: "model_output", content: [{ type: "text", text: "Yes." }] },
        { type: "user_input", content: [{ type: "text", text: "Now?" }] },
      ],
      stream: true,
      store: false,
      generation_config: { max_output_tokens: 2048, thinking_level: "low" },
    });
  });

  it("reads lines ending in CRLF", async () => {
    const { stream } = streamOf(sse(recorded.replaceAll("\n", "\r\n")));

    expect((await collect(stream)).join("")).toContain("the ask");
  });

  it("keeps what a cut-off reply said, and what it cost", async () => {
    const { stream } = streamOf(
      sse(recorded.replace('"status":"completed"', '"status":"incomplete"')),
    );

    expect(await collect(stream)).toHaveLength(2);
    expect(stream.usage?.outputTokens).toBe(335);
  });

  it.each([
    ["an error event", 'data: {"event_type":"error","error":{"code":"x"}}\n\n'],
    [
      "a stream that stops early",
      recorded.split("event: interaction.comp")[0]!,
    ],
    [
      "a failed status",
      recorded.replace('"completed","usage', '"failed","usage'),
    ],
  ])("fails on %s, its cost unknown", async (_name, text) => {
    const { stream } = streamOf(sse(text));

    await expect(collect(stream)).rejects.toBeInstanceOf(ProviderError);
    expect(stream.usage).toBeUndefined();
  });

  it("reports an HTTP failure", async () => {
    const { stream } = streamOf(new Response("no", { status: 500 }));

    await expect(collect(stream)).rejects.toMatchObject({ status: 500 });
  });

  it("stops the request when told to", async () => {
    const { fetch } = streamOf(sse(recorded));
    const controller = new AbortController();
    await collect(
      createGemini({ apiKey: "key", fetch }).stream({
        ...request,
        signal: controller.signal,
      }),
    );
    const signal = fetch.mock.calls[0]![1]!.signal!;
    controller.abort();

    expect(signal.aborted).toBe(true);
  });
});
