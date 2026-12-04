// @vitest-environment node
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InvalidOutputError, ProviderError } from "@/analysis/providers/errors";
import { fakeModel, fakeTranscriber } from "@/analysis/providers/fake";
import { goodAcoustics, makeWords } from "@/analysis/testing";
import type { Word } from "@/analysis/types";
import { main, type EvalDeps } from "./run";
import { uploadToAssemblyAi } from "./upload";

const ENV = {
  ANALYSIS_ENABLED: "true",
  ASSEMBLYAI_API_KEY: "assembly-key",
  GEMINI_API_KEY: "gemini-key",
  ACOUSTIC_URL: "http://127.0.0.1:8001",
  ACOUSTIC_SECRET: "acoustic-secret",
};

let dir: string;
let lines: string[];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "spark-eval-"));
  lines = [];
  await mkdir(join(dir, "audio"));
  for (const name of ["good.mp3", "weak.mp3"]) {
    await writeFile(join(dir, "audio", name), "not really audio");
  }
  await writeFile(
    join(dir, "manifest.json"),
    JSON.stringify({
      takes: [
        {
          id: "good",
          file: "good.mp3",
          type: "presentation",
          script: "A very private script.",
          annotations: { wordCount: 145 },
        },
        { id: "weak", file: "weak.mp3", type: "presentation" },
      ],
      pairs: [{ better: "good", worse: "weak", dimension: "Content" }],
    }),
  );
});

afterEach(() => rm(dir, { recursive: true, force: true }));

const judged = (level: number) => ({
  level,
  evidence: "Because.",
  moments: [{ startMs: 0, endMs: 2_000 }],
});

/** Judges `good` above `weak`, and coaches either. */
function judgingModel() {
  const coach = fakeModel();
  const calls = { judge: 0, coach: 0 };
  const model: EvalDeps["model"] = {
    async generate(request) {
      const reply = {
        content: judged(request.user.includes("private") ? 4 : 2),
        organization: judged(3),
      };
      const parsed = request.schema.safeParse(reply);
      if (!parsed.success) {
        calls.coach++;
        return coach.generate(request);
      }
      calls.judge++;
      return {
        value: parsed.data,
        model: "gemini-3.5-flash-lite",
        inputTokens: 1_000,
        outputTokens: 200,
      };
    },
  };
  return { model, calls };
}

function fakes(change: Partial<EvalDeps> = {}, words: Word[] = makeWords(145)) {
  const transcriber = fakeTranscriber({ words, pendingPolls: 1 });
  const { model, calls } = judgingModel();
  let clock = 0;
  const deps: EvalDeps = {
    acoustic: vi.fn(async () => goodAcoustics()),
    upload: vi.fn(async () => "https://cdn.example/upload/secret"),
    transcriber,
    model,
    now: () => (clock += 100),
    sleep: async () => {},
    ...change,
  };
  const make = vi.fn(() => deps);
  return { deps, make, transcriber, calls };
}

const run = (
  args: string[],
  make: () => EvalDeps,
  env: Record<string, string | undefined> = ENV,
) =>
  main(
    [
      "--manifest",
      join(dir, "manifest.json"),
      "--audio",
      join(dir, "audio"),
      "--out",
      join(dir, "results"),
      ...args,
    ],
    env,
    { print: (line) => lines.push(line), make },
  );

const output = () => lines.join("\n");

async function report() {
  const names = await readdir(join(dir, "results"));
  const read = (end: string) =>
    readFile(
      join(
        dir,
        "results",
        names.find((n) => n.endsWith(end))!,
      ),
      "utf8",
    );
  return { markdown: await read(".md"), json: JSON.parse(await read(".json")) };
}

describe("refusing to run", () => {
  it.each(Object.keys(ENV))("without %s", async (name) => {
    const { make } = fakes();
    expect(await run(["--yes"], make, { ...ENV, [name]: "" })).toBe(2);
    expect(output()).toContain(name);
    expect(make).not.toHaveBeenCalled();
  });

  it("never prints a key", async () => {
    await run(["--yes"], fakes().make, { ...ENV, ANALYSIS_ENABLED: "1" });
    expect(output()).not.toMatch(/assembly-key|gemini-key|acoustic-secret/);
  });

  it("when a file in the manifest is missing", async () => {
    await rm(join(dir, "audio", "weak.mp3"));
    const { make } = fakes();
    expect(await run(["--yes"], make)).toBe(2);
    expect(output()).toContain("weak.mp3");
    expect(make).not.toHaveBeenCalled();
  });

  it.each([[["--repeats", "1"]], [["--repeats", "x"]], [["--nonsense"]]])(
    "with %j",
    async (args) => {
      const { make } = fakes();
      expect(await run(args, make)).toBe(2);
      expect(make).not.toHaveBeenCalled();
    },
  );
});

describe("the estimate", () => {
  it("is stated, and nothing is sent without --yes", async () => {
    const { make, deps, transcriber, calls } = fakes();
    expect(await run([], make)).toBe(0);
    expect(output()).toMatch(/at most US\$0\.\d+/);
    expect(output()).toContain("--yes");
    expect(deps.upload).not.toHaveBeenCalled();
    expect(transcriber.submitted).toEqual([]);
    expect(calls).toEqual({ judge: 0, coach: 0 });
  });

  it("comes before the first paid call", async () => {
    let stated = "";
    const { make } = fakes({
      upload: async () => {
        stated ||= output();
        return "https://cdn.example/u";
      },
    });
    await run(["--yes"], make);
    expect(stated).toContain("at most US$");
  });
});

describe("a run", () => {
  it("judges each take five times, coaches once and reports", async () => {
    const { make, calls, transcriber } = fakes();
    expect(await run(["--yes"], make)).toBe(0);
    expect(calls).toEqual({ judge: 10, coach: 2 });
    expect(transcriber.submitted).toHaveLength(2);
    expect(transcriber.ends).toEqual([65_000, 65_000]);
    expect(transcriber.removed).toEqual(["fake-job-1", "fake-job-2"]);
    const { markdown, json } = await report();
    expect(json.passed).toBe(true);
    expect(json.takes[0]).toMatchObject({ id: "good", status: "judged" });
    expect(json.takes[0].costUsd).toBeGreaterThan(0);
    expect(json.takes[0].latencyMs.total).toBeGreaterThan(0);
    expect(markdown).toContain("Consistency");
    expect(markdown).toContain("Contrast pairs");
    expect(markdown).toContain("Measured features");
    expect(markdown).toContain("Cost and latency");
    // Nothing said, written or signed is kept.
    const kept = markdown + JSON.stringify(json) + output();
    expect(kept).not.toMatch(/word1|private script|upload\/secret|-key/);
  });

  it("fails when a check does", async () => {
    const { make } = fakes({}, makeWords(60));
    expect(await run(["--yes", "--repeats", "2"], make)).toBe(1);
    expect((await report()).json.passed).toBe(false);
  });

  it("sends nothing for silence", async () => {
    const { make, transcriber } = fakes({
      acoustic: async () =>
        goodAcoustics({ pitch: { medianHz: 0 }, loudness: { meanDb: -90 } }),
    });
    expect(await run(["--yes"], make)).toBe(1);
    expect(transcriber.submitted).toEqual([]);
    expect((await report()).json.takes[0].status).toBe("no-speech");
  });

  it("judges nothing when too little was said", async () => {
    const { make, calls, transcriber } = fakes({}, makeWords(5));
    expect(await run(["--yes"], make)).toBe(1);
    expect(calls.judge).toBe(0);
    expect(transcriber.removed).toHaveLength(2);
  });

  it("deletes the transcript and carries on when judging fails", async () => {
    const broken = vi.fn(async () => {
      throw new InvalidOutputError("level: too big", {
        model: "gemini-3.5-flash-lite",
        inputTokens: 1_000,
        outputTokens: 200,
      });
    });
    const { make, transcriber } = fakes({ model: { generate: broken } });
    expect(await run(["--yes"], make)).toBe(1);
    expect(transcriber.removed).toHaveLength(2);
    const [first] = (await report()).json.takes;
    expect(first.status).toBe("failed");
    // The refused replies were paid for.
    expect(first.costUsd).toBeGreaterThan(0.0005);
  });

  it("names a provider's failure without what was sent", async () => {
    const { make } = fakes({
      upload: async () => {
        throw new ProviderError("assemblyai", "http", false, 401);
      },
    });
    expect(await run(["--yes"], make)).toBe(1);
    expect((await report()).json.takes[0].error).toBe(
      "assemblyai: http (HTTP 401)",
    );
  });

  it("gives up on a transcript that never comes", async () => {
    const { make, deps } = fakes();
    deps.transcriber = fakeTranscriber({ words: [], pendingPolls: 1e9 });
    let clock = 0;
    deps.now = () => (clock += 60_000);
    expect(await run(["--yes"], make)).toBe(1);
    expect((await report()).json.takes[0].status).toBe("failed");
  });
});

describe("uploading to AssemblyAI", () => {
  it("sends the bytes with the key and gives back their address", async () => {
    const fetch = vi.fn(async () =>
      Response.json({ upload_url: "https://cdn.assemblyai.com/upload/x" }),
    );
    const path = join(dir, "audio", "good.mp3");
    expect(await uploadToAssemblyAi(path, "k", fetch)).toBe(
      "https://cdn.assemblyai.com/upload/x",
    );
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.assemblyai.com/v2/upload");
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("error");
    expect(init.headers).toMatchObject({ authorization: "k" });
    expect(String(init.body)).toBe("not really audio");
  });
});
