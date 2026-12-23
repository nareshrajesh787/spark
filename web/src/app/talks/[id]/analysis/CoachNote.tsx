// What the coach says: something that worked, what to fix, what to keep.
import type { Coaching } from "@/analysis/judgments";
import type { Previous } from "@/analysis/repo";
import { Badge } from "@/components/ui/Badge";
import { CheckIcon, PlusIcon, RepeatIcon } from "@/components/ui/icons";
import { Summary } from "@/components/ui/Summary";
import { FixRating } from "./FixRating";
import { fixNote } from "./format";
import { MomentChip, PlayThisMoment } from "./moments";
import type { AnalysisData } from "./types";

/** Whether a fix was also asked for last time. */
function FixPill({ back }: { back: boolean }) {
  return (
    <Badge className="gap-1.5 self-start">
      {back ? <RepeatIcon /> : <PlusIcon />}
      {back ? "Back again" : "New"}
    </Badge>
  );
}

export function CoachNote({
  takeId,
  coaching,
  previous = null,
  ratings = {},
}: {
  /** Absent for the sample report, whose fixes can't be rated. */
  takeId?: string;
  coaching: Coaching;
  previous?: Previous | null;
  ratings?: AnalysisData["fixRatings"];
}) {
  const [opener, ...rest] = coaching.strengths;
  const { fixes, otherIssues } = coaching;
  return (
    <div className="flex flex-col gap-5">
      {opener && (
        <section className="flex flex-col items-start gap-3 rounded-xl border-4 border-coral bg-surf px-6 py-5 @md:px-8 @md:py-6">
          <h3 className="flex items-center gap-2.5 text-xl">
            <span className="grid size-8 place-items-center rounded-full bg-coral text-oncoral">
              <CheckIcon />
            </span>
            What worked
          </h3>
          <p className="max-w-prose text-lg font-semibold text-balance wrap-anywhere">
            {opener.text}
          </p>
          <MomentChip moment={opener.moment} detail="hear it" />
        </section>
      )}

      <section
        data-surface="block"
        className="flex flex-col rounded-xl bg-block px-6 py-6 text-onblock @md:px-8 @md:py-7"
      >
        <h3 className="text-xl text-coral">
          {fixes.length === 1 ? "Your next fix" : "Your next fixes"}
        </h3>
        <ol className="flex flex-col divide-y-2 divide-onblock/20">
          {fixes.map((fix, index) => (
            <li
              key={index}
              className="flex flex-col gap-3 py-5 last:pb-0 @md:flex-row @md:gap-4"
            >
              {fixes.length > 1 && (
                <span
                  aria-hidden="true"
                  className="grid size-9 shrink-0 place-items-center rounded-full bg-coral font-display text-lg font-extrabold text-oncoral"
                >
                  {index + 1}
                </span>
              )}
              <div className="flex min-w-0 flex-col gap-3 wrap-anywhere">
                {previous && (
                  <FixPill
                    back={fixNote(fix.title, previous.fixTitles) === "back"}
                  />
                )}
                <h4 className="text-2xl">{fix.title}</h4>
                <p className="max-w-prose text-lg">{fix.why}</p>
                <p className="max-w-prose border-l-4 border-coral pl-3.5">
                  <strong className="block">Try this</strong>
                  {fix.how}
                </p>
                <PlayThisMoment moment={fix.moment} />
                {takeId && (
                  <FixRating
                    takeId={takeId}
                    index={index}
                    title={fix.title}
                    saved={ratings[index]}
                  />
                )}
              </div>
            </li>
          ))}
        </ol>
      </section>

      {rest.length > 0 && (
        <section className="flex flex-col gap-3 rounded-lg bg-surf p-5">
          <h3 className="text-xl">Keep doing</h3>
          <ul className="flex flex-col divide-y-2 divide-line">
            {rest.map((strength, index) => (
              <li
                key={index}
                className="flex flex-col items-start gap-2 py-3 first:pt-0 last:pb-0"
              >
                <p className="max-w-prose wrap-anywhere">{strength.text}</p>
                <MomentChip moment={strength.moment} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {otherIssues.length > 0 && (
        <details className="group rounded-lg bg-surf px-5">
          <Summary className="font-semibold">
            Also noticed, for later ({otherIssues.length})
          </Summary>
          <ul className="flex list-disc flex-col gap-1.5 pb-4 pl-5 wrap-anywhere">
            {otherIssues.map((issue, index) => (
              <li key={index}>{issue}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
