// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { assemblyAiFromEnv, createAssemblyAi } from "./assemblyai";
import { ProviderError } from "./errors";
import completed from "./fixtures/assemblyai-completed.json";
import submitted from "./fixtures/assemblyai-submitted.json";

const JOB = completed.id;
const AUDIO = "https://blob.example/take.webm?signature=secret-signature";

function setup(body: unknown, status = 200) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    Response.json(body, { status }),
  );
  return { fetch, transcriber: createAssemblyAi({ apiKey: "aai-key", fetch }) };
}

const sent = (fetch: ReturnType<typeof setup>["fetch"]) => {
  const [url, init] = fetch.mock.calls[0];
  return { url: String(url), init: init!, headers: new Headers(init!.headers) };
};

const failure = (work: Promise<unknown>) =>
  work.then(
    () => expect.fail("expected a failure"),
    (error: unknown) => error as ProviderError,
  );

describe("submit", () => {
  it("asks for a verbatim transcript without speaker labels and returns the job id", async () => {
    const { fetch, transcriber } = setup(submitted);

    await expect(transcriber.submit(AUDIO)).resolves.toBe(JOB);

    const { url, init, headers } = sent(fetch);
    expect(url).toBe("https://api.assemblyai.com/v2/transcript");
    expect(init.method).toBe("POST");
    expect(headers.get("authorization")).toBe("aai-key");
    expect(JSON.parse(String(init.body))).toEqual({
      audio_url: AUDIO,
      speech_models: ["assemblyai-stt-3-7", "universal-2"],
      disfluencies: true,
      speaker_labels: false,
      language_detection: true,
      language_detection_options: {
        on_no_speech_detected: "fallback",
        fallback_language: "en",
      },
    });
  });

  it("asks for no more audio than was measured", async () => {
    const { fetch, transcriber } = setup(submitted);

    await transcriber.submit(AUDIO, { endAtMs: 65_000.4 });

    expect(JSON.parse(String(sent(fetch).init.body)).audio_end_at).toBe(65_001);
  });

  it("keeps the length the provider heard", async () => {
    const { transcriber } = setup({ ...completed, audio_duration: 3600 });

    expect(await transcriber.poll(JOB)).toMatchObject({
      audioDurationMs: 3_600_000,
    });
  });

  it("uses the configured speech model", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      Response.json(submitted),
    );
    await assemblyAiFromEnv(
      { ASSEMBLYAI_API_KEY: "k", ASSEMBLYAI_MODEL: "universal-2" },
      fetch,
    ).submit(AUDIO);
    expect(
      JSON.parse(String(fetch.mock.calls[0][1]!.body)).speech_models,
    ).toEqual(["universal-2"]);
  });

  it("refuses to start without a key", () => {
    expect(() => assemblyAiFromEnv({})).toThrow("ASSEMBLYAI_API_KEY");
  });

  it.each([
    [429, true],
    [500, false],
    [503, false],
    [401, false],
    [400, false],
  ])(
    "marks HTTP %i retryable: %s, without repeating what was sent",
    async (status, retryable) => {
      const { transcriber } = setup(
        { error: `could not download ${AUDIO}` },
        status,
      );

      const error = await failure(transcriber.submit(AUDIO));

      expect(error).toBeInstanceOf(ProviderError);
      expect(error).toMatchObject({ code: "http", status, retryable });
      expect(`${error.message} ${JSON.stringify(error)}`).not.toMatch(
        /secret-signature|aai-key/,
      );
    },
  );

  it("does not retry after a network failure, as the job may exist", async () => {
    const transcriber = createAssemblyAi({
      apiKey: "k",
      fetch: async () => {
        throw new TypeError(`fetch failed for ${AUDIO}`);
      },
    });

    const error = await failure(transcriber.submit(AUDIO));

    expect(error).toMatchObject({ code: "network", retryable: false });
    expect(error.message).not.toContain("secret-signature");
  });

  it("rejects a reply of the wrong shape", async () => {
    const { transcriber } = setup({ surprise: true });
    expect(await failure(transcriber.submit(AUDIO))).toMatchObject({
      code: "bad-response",
    });
  });
});

describe("poll", () => {
  it.each(["queued", "processing"])(
    "is pending while the job is %s",
    async (status) => {
      const { fetch, transcriber } = setup({ ...submitted, status });

      await expect(transcriber.poll(JOB)).resolves.toBe("pending");
      expect(sent(fetch).url).toBe(
        `https://api.assemblyai.com/v2/transcript/${JOB}`,
      );
    },
  );

  it("returns the words with their times", async () => {
    const { transcriber } = setup(completed);

    await expect(transcriber.poll(JOB)).resolves.toEqual({
      providerJobId: JOB,
      language: "en",
      audioDurationMs: 2_000,
      words: [
        { text: "Um,", startMs: 120, endMs: 360, confidence: 0.91 },
        { text: "hello", startMs: 900, endMs: 1220, confidence: 0.99 },
        { text: "everyone.", startMs: 1240, endMs: 1800, confidence: 0.98 },
      ],
    });
  });

  it("returns no words for audio with no speech", async () => {
    const { transcriber } = setup({ ...completed, text: "", words: null });
    await expect(transcriber.poll(JOB)).resolves.toMatchObject({ words: [] });
  });

  it("fails for good when the job failed, without repeating the provider's text", async () => {
    const { transcriber } = setup({
      ...submitted,
      status: "error",
      error: `bad file ${AUDIO}`,
    });

    const error = await failure(transcriber.poll(JOB));

    expect(error).toMatchObject({
      code: "transcription-failed",
      retryable: false,
    });
    expect(error.message).not.toContain("secret-signature");
  });

  it("keeps a job id from reaching another path", async () => {
    const { fetch, transcriber } = setup(completed);
    await transcriber.poll("../upload");
    expect(sent(fetch).url).toBe(
      "https://api.assemblyai.com/v2/transcript/..%2Fupload",
    );
  });
});

describe("polling through trouble", () => {
  it.each([429, 500, 503])("may be repeated after HTTP %i", async (status) => {
    const { transcriber } = setup({}, status);
    expect(await failure(transcriber.poll(JOB))).toMatchObject({
      retryable: true,
    });
  });

  it("may be repeated after a network failure", async () => {
    const transcriber = createAssemblyAi({
      apiKey: "k",
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
    });
    expect(await failure(transcriber.poll(JOB))).toMatchObject({
      code: "network",
      retryable: true,
    });
  });
});

describe("remove", () => {
  it("deletes the transcript at the provider", async () => {
    const { fetch, transcriber } = setup(completed);

    await transcriber.remove(JOB);

    const { url, init, headers } = sent(fetch);
    expect(url).toBe(`https://api.assemblyai.com/v2/transcript/${JOB}`);
    expect(init.method).toBe("DELETE");
    expect(headers.get("authorization")).toBe("aai-key");
  });

  it("is done when the transcript is already gone", async () => {
    const { transcriber } = setup({ error: "not found" }, 404);
    await expect(transcriber.remove(JOB)).resolves.toBeUndefined();
  });

  it("fails when the provider could not delete it", async () => {
    const { transcriber } = setup({}, 503);
    expect(await failure(transcriber.remove(JOB))).toMatchObject({
      retryable: true,
    });
  });
});
