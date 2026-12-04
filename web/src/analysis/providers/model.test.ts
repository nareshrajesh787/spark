// @vitest-environment node
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { InvalidOutputError, ProviderError } from "./errors";
import { fakeModel, fakeTranscriber } from "./fake";
import { meter } from "./model";

const schema = z.object({ n: z.number() });
const request = { system: "s", user: "u", schema };

describe("fakeModel", () => {
  it("answers with each reply in turn and records the requests", async () => {
    const model = fakeModel([{ n: 1 }, { n: 2 }]);

    await expect(model.generate(request)).resolves.toMatchObject({
      value: { n: 1 },
    });
    await expect(model.generate(request)).resolves.toMatchObject({
      value: { n: 2 },
    });
    expect(model.requests).toHaveLength(2);
  });

  it("validates a reply like a real model", async () => {
    await expect(
      fakeModel([{ n: "one" }]).generate(request),
    ).rejects.toBeInstanceOf(InvalidOutputError);
  });
});

describe("meter", () => {
  it("records the usage of good and invalid replies alike", async () => {
    const metered = meter(fakeModel([{ n: "one" }, { n: 2 }]));

    await expect(metered.model.generate(request)).rejects.toThrow();
    await metered.model.generate(request);

    const usage = { model: "fake-model", inputTokens: 100, outputTokens: 50 };
    expect(metered.calls).toEqual([usage, usage]);
  });
});

describe("meter and failures", () => {
  it("records what a failed generation cost, when it cost anything", async () => {
    const usage = { model: "m", inputTokens: 9, outputTokens: 8 };
    const metered = meter(
      fakeModel([
        new ProviderError(
          "gemini",
          "generation-failed",
          true,
          undefined,
          usage,
        ),
        new ProviderError("gemini", "network", true),
      ]),
    );

    await expect(metered.model.generate(request)).rejects.toThrow();
    await expect(metered.model.generate(request)).rejects.toThrow();

    expect(metered.calls).toEqual([usage]);
  });
});

describe("fakeTranscriber", () => {
  const words = [{ text: "hi", startMs: 0, endMs: 100, confidence: 1 }];

  it("is pending as often as asked, then returns the words, then forgets them", async () => {
    const transcriber = fakeTranscriber({ words, pendingPolls: 1 });

    const job = await transcriber.submit("https://example.com/a.webm");
    await expect(transcriber.poll(job)).resolves.toBe("pending");
    await expect(transcriber.poll(job)).resolves.toEqual({
      words,
      language: "en",
      providerJobId: job,
    });
    await transcriber.remove(job);
    expect(transcriber.removed).toEqual([job]);
  });
});
