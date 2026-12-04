// What a run found. Holds levels, measures, costs and times only: nothing that
// was said, written or signed.
import type { Dimension } from "@/analysis/rubrics";
import type { Consistency } from "./consistency";
import type { Contrast } from "./contrast";
import type { FeatureRow } from "./features";

export type Latency = {
  acoustic: number;
  transcription: number;
  /** One judging pass: the mean of the repeats. */
  judging: number;
  coaching: number;
  /** What a speaker would wait for: one of each. */
  total: number;
};

export type TakeResult = {
  id: string;
  status: "judged" | "no-speech" | "too-long" | "failed";
  durationMs: number;
  error?: string;
  consistency: Consistency[];
  features: FeatureRow[];
  /** Estimated spend on this take, all repeats included. */
  costUsd: number;
  /** Estimated spend on analysing it once, as the app would. */
  analysisCostUsd: number;
  latencyMs?: Latency;
};

export type Report = {
  at: string;
  rubricVersion: string;
  speechModel: string;
  languageModel: string;
  repeats: number;
  takes: TakeResult[];
  contrast: Contrast[];
  passed: boolean;
};

/** Every take judged, and every check on it met. */
export const passed = (takes: TakeResult[], pairs: Contrast[]) =>
  takes.every(
    (take) =>
      take.status === "judged" &&
      [...take.consistency, ...take.features].every((row) => row.ok),
  ) && pairs.every((pair) => pair.ok);

export const usd = (amount: number) => `US$${amount.toFixed(4)}`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const mark = (ok: boolean) => (ok ? "pass" : "FAIL");
const cell = (value: string) => value.replaceAll("|", "\\|");

function table(head: string[], rows: string[][]) {
  if (!rows.length) return "Nothing to check.";
  return [head, head.map(() => "---"), ...rows]
    .map((row) => `| ${row.map(cell).join(" | ")} |`)
    .join("\n");
}

const level = (value: number | null) => (value === null ? "-" : String(value));

export function toMarkdown(report: Report): string {
  const { takes } = report;
  const consistencyRows = takes.flatMap((take) =>
    take.consistency.map((row) => [
      take.id,
      row.dimension satisfies Dimension,
      row.levels.join(" "),
      mark(row.ok),
    ]),
  );
  const featureRows = takes.flatMap((take) =>
    take.features.map((row) => [
      take.id,
      row.feature,
      String(row.expected),
      String(Math.round(row.measured * 10) / 10),
      mark(row.ok),
    ]),
  );
  const costRows = takes.map((take) => {
    const t = take.latencyMs;
    return [
      take.id,
      take.error ? `${take.status}: ${take.error}` : take.status,
      seconds(take.durationMs),
      usd(take.analysisCostUsd),
      usd(take.costUsd),
      t
        ? `${seconds(t.total)} (acoustic ${seconds(t.acoustic)}, transcript ${seconds(t.transcription)}, judging ${seconds(t.judging)}, coaching ${seconds(t.coaching)})`
        : "-",
    ];
  });
  const spent = takes.reduce((sum, take) => sum + take.costUsd, 0);
  return [
    `# Evaluation ${report.at}: ${report.passed ? "passed" : "failed"}`,
    `Rubrics ${report.rubricVersion}, speech ${report.speechModel}, language ${report.languageModel}, ${report.repeats} judgments a take. Estimated spend ${usd(spent)}.`,
    "## Consistency (within one level)",
    table(["Take", "Dimension", "Levels", "Result"], consistencyRows),
    "## Contrast pairs",
    table(
      ["Stronger", "Weaker", "Dimension", "Levels", "Result"],
      report.contrast.map((row) => [
        row.better,
        row.worse,
        row.dimension,
        `${level(row.betterLevel)} over ${level(row.worseLevel)}`,
        mark(row.ok),
      ]),
    ),
    "## Measured features",
    table(["Take", "Feature", "By hand", "Measured", "Result"], featureRows),
    "## Cost and latency",
    table(
      ["Take", "Outcome", "Length", "One analysis", "This run", "Latency"],
      costRows,
    ),
    "",
  ].join("\n\n");
}
