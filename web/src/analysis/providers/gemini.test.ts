// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { InvalidOutputError, ProviderError } from "./errors";
import completed from "./fixtures/gemini-completed.json";
import { createGemini, DEFAULT_GEMINI_MODEL, geminiFromEnv } from "./gemini";
import { MAX_OUTPUT_TOKENS } from "./model";
import { estimateTokens } from "./pricing";

const schema = z.object({
  answer: z.string().min(1),
  score: z.int().min(1).max(5),
});
const request = {
  system: "Judge it.",
  user: "<data>private words</data>",
  schema,
};

function setup(body: unknown, status = 200) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    Response.json(body, { status }),
  );
  return { fetch, model: createGemini({ apiKey: "g-key", fetch }) };
}

const saying = (text: string) => ({
  ...completed,
  steps: [{ type: "model_output", content: [{ type: "text", text }] }],
});

const failure = (work: Promise<unknown>) =>
  work.then(
    () => expect.fail("expected a failure"),
    (error: unknown) => error as Error,
  );

describe("generate", () => {
  it("sends one stateless, unstored request for JSON matching the schema", async () => {
    const { fetch, model } = setup(completed);

    await model.generate(request);

    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toBe(
      "https://generativelanguage.googleapis.com/v1beta/interactions",
    );
    expect(init!.method).toBe("POST");
    const headers = new Headers(init!.headers);
    expect(headers.get("x-goog-api-key")).toBe("g-key");
    expect(headers.get("api-revision")).toBe("2026-05-20");
    expect(JSON.parse(String(init!.body))).toEqual({
      model: DEFAULT_GEMINI_MODEL,
      system_instruction: "Judge it.",
      input: "<data>private words</data>",
      store: false,
      generation_config: {
        max_output_tokens: MAX_OUTPUT_TOKENS,
        thinking_level: "low",
      },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            answer: { type: "string", minLength: 1 },
            score: { type: "integer", minimum: 1, maximum: 5 },
          },
          required: ["answer", "score"],
          additionalProperties: false,
        },
      },
    });
  });

  it("returns the validated value, the model and the tokens billed", async () => {
    const { model } = setup(completed);

    await expect(model.generate(request)).resolves.toEqual({
      value: { answer: "yes", score: 4 },
      inputTokens: 70,
      outputTokens: 42,
      model: "gemini-3.5-flash-lite",
    });
  });

  it("takes the model id from configuration", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      Response.json(completed),
    );

    await geminiFromEnv(
      { GEMINI_API_KEY: "k", GEMINI_MODEL: "gemini-3.8-flash" },
      fetch,
    ).generate(request);

    expect(JSON.parse(String(fetch.mock.calls[0][1]!.body)).model).toBe(
      "gemini-3.8-flash",
    );
  });

  it("defaults to the low-cost Flash model", () => {
    expect(DEFAULT_GEMINI_MODEL).toBe("gemini-3.5-flash-lite");
  });

  it("refuses to start without a key", () => {
    expect(() => geminiFromEnv({})).toThrow("GEMINI_API_KEY");
  });

  it.each([
    ["not JSON", saying("Sure! Here you go")],
    ["outside the schema", saying('{"answer":"yes","score":9}')],
    ["cut off", { ...saying('{"answer":'), status: "incomplete" }],
  ])("reports output that is %s, with its cost", async (_, body) => {
    const { model } = setup(body);

    const error = await failure(model.generate(request));

    expect(error).toBeInstanceOf(InvalidOutputError);
    expect((error as InvalidOutputError).usage).toEqual({
      inputTokens: 70,
      outputTokens: 42,
      model: "gemini-3.5-flash-lite",
    });
  });

  it("names the field that was wrong without quoting the output", async () => {
    const { model } = setup(
      saying('{"answer":"private words","score":"private words"}'),
    );

    const error = (await failure(
      model.generate(request),
    )) as InvalidOutputError;

    expect(error.issues).toContain("score");
    expect(`${error.issues} ${error.message}`).not.toContain("private words");
  });

  it.each(["failed", "cancelled"])(
    "fails when the interaction %s",
    async (status) => {
      const { model } = setup({ ...completed, status, steps: [] });
      expect(await failure(model.generate(request))).toMatchObject({
        code: "generation-failed",
      });
    },
  );

  it.each([
    [429, true],
    [503, true],
    [403, false],
  ])(
    "marks HTTP %i retryable: %s, without repeating the request",
    async (status, retryable) => {
      const { model } = setup(
        { error: { message: "echo: private words g-key" } },
        status,
      );

      const error = await failure(model.generate(request));

      expect(error).toBeInstanceOf(ProviderError);
      expect(error).toMatchObject({ code: "http", status, retryable });
      expect(`${error.message} ${JSON.stringify(error)}`).not.toMatch(
        /private words|g-key/,
      );
    },
  );

  const worstCase = {
    model: DEFAULT_GEMINI_MODEL,
    outputTokens: MAX_OUTPUT_TOKENS,
  };
  const atLeast = estimateTokens(request.system + request.user);

  it.each([
    ["missing", undefined],
    ["incomplete", { total_input_tokens: 70 }],
  ])("assumes the worst when usage is %s", async (_, usage) => {
    const { model } = setup({ ...completed, usage });

    const reply = await model.generate(request);

    expect(reply).toMatchObject(worstCase);
    expect(reply.inputTokens).toBeGreaterThan(atLeast);
  });

  it("charges a failed interaction as the worst case", async () => {
    const { model } = setup({ ...completed, status: "failed", steps: [] });

    const error = (await failure(model.generate(request))) as ProviderError;

    expect(error.usage).toMatchObject(worstCase);
    expect(error.usage!.inputTokens).toBeGreaterThan(atLeast);
  });
});
