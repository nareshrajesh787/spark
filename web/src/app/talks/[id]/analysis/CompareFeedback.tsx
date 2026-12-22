// What the feedback on two takes says of one against the other.
import type { Alignment, ScriptSection, Span } from "@/analysis/types";
import { DIMENSIONS, LEVEL_LABELS } from "@/analysis/rubrics";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { TakeSummary } from "../TakesList";
import { changeText, isUnderWay, problemText, scriptState } from "./format";
import { Change } from "./Levels";
import { MomentChip, MomentContext } from "./moments";
import { STATES } from "./ScriptCoverage";
import type { AnalysisData } from "./types";
import type { Entry } from "./use-analyses";

type Compared = TakeSummary & { name: string };

export type ComparedFeedback = {
  entries: Record<string, Entry>;
  onRefresh: (takeId: string) => Promise<unknown>;
};

/** The section of a take now playing. */
export type PlayingSection = { takeId: string; key: string } | null;

/** Why a take's feedback can't be compared, or null when it can. */
function reason(name: string, { data, problem }: Entry = {}): string | null {
  if (data?.status === "done" && data.judgment) return null;
  if (problem === "signed-out") {
    return `You’ve been signed out, so ${name}’s feedback can’t be opened. Sign in in another tab, then check again.`;
  }
  if (problem === "unreachable") {
    return `We couldn’t reach Spark for ${name}’s feedback.`;
  }
  if (problem === "gone") {
    return `${name}’s feedback is no longer available. Reload the page.`;
  }
  if (data === undefined) return `Opening feedback on ${name}…`;
  if (data === null) return `${name} hasn’t had feedback yet.`;
  if (isUnderWay(data.status) && !data.canRetry) {
    return `Feedback on ${name} is still in progress.`;
  }
  const told = problemText(data, new Date());
  return told
    ? `${name}: ${told.title}. ${told.detail}`
    : `${name} has no levels to compare.`;
}

/**
 * Levels by dimension and the script section by section, or why not. The older
 * take comes first.
 */
export function CompareFeedback({
  takes,
  entries,
  onRefresh,
  playing,
  silenced,
  onToggle,
}: ComparedFeedback & {
  takes: [Compared, Compared];
  playing: PlayingSection;
  silenced: boolean;
  onToggle: (takeId: string, span: Span, durationMs: number) => void;
}) {
  const [first, second] = takes;
  const [a, b] = takes.map((take) => entries[take.id]?.data);
  const missing = takes.flatMap((take) => {
    const entry = entries[take.id];
    const text = reason(take.name, entry);
    const retry =
      entry?.problem === "unreachable" || entry?.problem === "signed-out";
    return text ? [{ take, text, retry }] : [];
  });
  const judged = missing.length === 0;
  const unaligned =
    judged && !a!.alignment !== !b!.alignment
      ? a!.alignment
        ? second.name
        : first.name
      : null;

  return (
    <>
      <div
        role="status"
        className="flex flex-col items-start gap-2 empty:hidden"
      >
        {missing.map(({ take, text, retry }) => (
          <div key={take.id} className="flex flex-col items-start gap-2">
            <p className="max-w-prose text-sm font-semibold">{text}</p>
            {retry && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void onRefresh(take.id)}
              >
                Check again
              </Button>
            )}
          </div>
        ))}
        {unaligned && (
          <p className="text-sm font-semibold">
            {unaligned} has no script coverage, so sections aren’t compared.
          </p>
        )}
      </div>
      {judged && <CompareLevels takes={takes} data={[a!, b!]} />}
      {a?.alignment && b?.alignment && (
        <CompareSections
          takes={takes}
          alignments={[a.alignment, b.alignment]}
          durations={[
            a.measures?.durationMs ?? first.durationMs,
            b.measures?.durationMs ?? second.durationMs,
          ]}
          playing={playing}
          silenced={silenced}
          onToggle={onToggle}
        />
      )}
    </>
  );
}

function CompareLevels({
  takes,
  data,
}: {
  takes: [Compared, Compared];
  data: [AnalysisData, AnalysisData];
}) {
  return (
    <section aria-label="Levels" className="flex flex-col gap-3">
      <h3 className="text-lg">Levels</h3>
      <ul className="flex flex-col divide-y-2 divide-line">
        {DIMENSIONS.map((name) => {
          const [before, after] = data.map(
            (d) => d.judgment!.dimensions.find((x) => x.name === name)?.level,
          );
          if (!before || !after) return null;
          return (
            <li key={name} className="flex flex-col gap-2 py-3">
              <p className="font-semibold">{name}</p>
              <div className="grid grid-cols-2 gap-3">
                {[before, after].map((level, i) => (
                  <p key={takes[i]!.id} className="flex flex-col">
                    <span className="text-xs text-muted">{takes[i]!.name}</span>{" "}
                    <span className="font-display text-xl font-extrabold">
                      {LEVEL_LABELS[level - 1]}
                    </span>{" "}
                    <span className="text-xs text-muted">
                      Level {level} of 5
                    </span>
                  </p>
                ))}
              </div>
              <Change {...changeText(before, after, takes[0].name)} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type Row = [ScriptSection | undefined, ScriptSection | undefined];

/**
 * The sections of both scripts, matched by their words, since the script may
 * have been edited between takes. The newer script's order leads.
 */
function matchSections(before: Alignment, after: Alignment): Row[] {
  const rows: Row[] = [];
  let next = 0;
  for (const section of after.sections) {
    const at = before.sections.findIndex(
      (old, i) => i >= next && old.text === section.text,
    );
    if (at >= 0) {
      for (; next < at; next++) rows.push([before.sections[next], undefined]);
      next++;
    }
    rows.push([at >= 0 ? before.sections[at] : undefined, section]);
  }
  for (const old of before.sections.slice(next)) rows.push([old, undefined]);
  return rows;
}

function CompareSections({
  takes,
  alignments,
  durations,
  playing,
  silenced,
  onToggle,
}: {
  takes: [Compared, Compared];
  alignments: [Alignment, Alignment];
  durations: [number, number];
  playing: PlayingSection;
  silenced: boolean;
  onToggle: (takeId: string, span: Span, durationMs: number) => void;
}) {
  return (
    <section aria-label="Script sections" className="flex flex-col gap-3">
      <h3 className="text-lg">Script sections</h3>
      <ol className="flex flex-col divide-y-2 divide-line">
        {matchSections(...alignments).map((row, index) => (
          <li key={index} className="flex flex-col gap-2 py-3">
            <p className="line-clamp-3 max-w-prose wrap-anywhere">
              {(row[1] ?? row[0])!.text}
            </p>
            <div className="grid grid-cols-2 gap-3">
              {takes.map((take, i) => {
                const section = row[i];
                const state = section && STATES[scriptState(section)];
                return (
                  <div
                    key={take.id}
                    role="group"
                    aria-label={take.name}
                    className="flex min-w-0 flex-col items-start gap-2"
                  >
                    <span className="text-xs text-muted">{take.name}</span>
                    {!section ? (
                      <p className="text-sm">Not in this take’s script</p>
                    ) : (
                      <>
                        <Badge tone={state!.tone}>{state!.label}</Badge>
                        {section.span && (
                          <MomentContext
                            value={{
                              playing:
                                playing?.takeId === take.id
                                  ? playing.key
                                  : null,
                              silenced,
                              toggle: (span) =>
                                onToggle(take.id, span, durations[i]!),
                            }}
                          >
                            <MomentChip
                              moment={section.span}
                              of={`${take.name}, section ${index + 1}`}
                            />
                          </MomentContext>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
