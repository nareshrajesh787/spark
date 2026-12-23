"use client";

// After talk day: how it went, and how far the rehearsals came.
import { useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";
import type { Progression } from "@/analysis/repo";
import { DIMENSIONS, LEVEL_LABELS } from "@/analysis/rubrics";
import { useBackGuard } from "@/components/shell/back-guard";
import { useNavGuard } from "@/components/shell/nav-guard";
import { useUnloadWarning } from "@/components/shell/use-unload-warning";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Field } from "@/components/ui/Field";
import { saveWrapUp } from "@/talks/actions";
import { parseCalendarDate } from "@/talks/countdown";
import {
  WRAP_UP_NOTE_MAX,
  WRAP_UP_RATINGS,
  type WrapUpRating,
} from "@/talks/schema";
import { useToday } from "@/talks/use-today";
import { clockMs, timeVerdict } from "./analysis/format";
import { PracticeBridge } from "./PracticeBridge";
import type { TakeSummary } from "./TakesList";

const LABELS: Record<WrapUpRating, string> = {
  better: "Better than rehearsal",
  same: "About the same",
  rougher: "Rougher than rehearsal",
};
const LOSE = "Leave without saving? Your note on the talk will be lost.";
const FAILED = "We couldn’t save that. Try again.";
const CHOOSE = "Choose how it went.";

export type WrapUpData = {
  rating: WrapUpRating | null;
  note: string;
  /** Null with analysis off, or before any take is analysed. */
  progression: Progression | null;
};

type WrapUpProps = WrapUpData & {
  talk: {
    id: string;
    talkDate: string;
    timeLimitMinSec: number | null;
    timeLimitMaxSec: number | null;
  };
  takes: TakeSummary[];
};

/** Shown once the talk date is past in the viewer's calendar. */
export function WrapUp({ talk, takes, progression, ...stored }: WrapUpProps) {
  const router = useRouter();
  const today = useToday();
  const headingId = useId();
  const questionId = useId();
  const errorId = useId();
  const choices = useRef<HTMLFieldSetElement>(null);
  const [saved, setSaved] = useState({
    rating: stored.rating,
    note: stored.note,
  });
  const [rating, setRating] = useState(stored.rating);
  const [note, setNote] = useState(stored.note);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  /** Browser Back was pressed with changes unsaved. */
  const [asking, setAsking] = useState(false);
  const unsaved = rating !== saved.rating || note !== saved.note;

  useUnloadWarning(unsaved);
  useNavGuard(unsaved, LOSE);
  const back = useBackGuard({
    armed: unsaved,
    held: unsaved,
    onHeld: () => setAsking(true),
    discard: () => {
      setRating(saved.rating);
      setNote(saved.note);
      setAsking(false);
    },
    // Not a string while saving, so no note typed can pass for it.
    work: saving || `${rating} ${note}`,
  });

  if (!today || parseCalendarDate(talk.talkDate) >= today) return null;

  /** Anything done to the form answers what was last said about it. */
  function changed() {
    setDone(false);
    setError(null);
    setSignedOut(false);
    setAsking(false);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    changed();
    if (!rating) {
      choices.current?.querySelector("input")?.focus();
      return setError(CHOOSE);
    }
    setSaving(true);
    const result = await saveWrapUp(talk.id, { rating, note }).catch(() => ({
      ok: false as const,
      error: FAILED,
      signedOut: undefined,
    }));
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      setSignedOut(result.signedOut ?? false);
      return;
    }
    setSaved({ rating, note });
    setDone(true);
    setAsking(false);
    router.refresh();
  }

  return (
    <section
      aria-labelledby={headingId}
      className="flex min-w-0 flex-col gap-4 rounded-lg bg-surf p-5 wrap-anywhere"
    >
      <h2 id={headingId} className="text-xl">
        How did it go?
      </h2>
      <form onSubmit={save} noValidate className="flex flex-col gap-3">
        <fieldset
          ref={choices}
          aria-labelledby={headingId}
          disabled={saving}
          className="flex min-w-0 flex-wrap gap-2"
        >
          {WRAP_UP_RATINGS.map((value) => (
            <Chip
              key={value}
              type="radio"
              name="rating"
              value={value}
              checked={rating === value}
              aria-invalid={error === CHOOSE || undefined}
              aria-describedby={error === CHOOSE ? errorId : undefined}
              onChange={() => {
                setRating(value);
                changed();
              }}
            >
              {LABELS[value]}
            </Chip>
          ))}
        </fieldset>
        <Field label="Note (optional)" hint="Up to 500 characters.">
          <textarea
            rows={3}
            maxLength={WRAP_UP_NOTE_MAX}
            value={note}
            readOnly={saving}
            onChange={(event) => {
              setNote(event.target.value);
              changed();
            }}
          />
        </Field>
        {error && (
          <p
            id={errorId}
            role="alert"
            className="text-sm font-semibold text-danger"
          >
            {error}
          </p>
        )}
        {signedOut && (
          // A new tab, so this one keeps the text.
          <a
            href="/sign-in"
            target="_blank"
            rel="noopener"
            className="inline-flex min-h-control-sm items-center self-start text-sm font-semibold underline underline-offset-4"
          >
            Sign in (opens a new tab)
          </a>
        )}
        {asking && unsaved && !saving ? (
          <div
            role="group"
            data-confirmation
            aria-labelledby={questionId}
            className="flex flex-col gap-3 rounded-lg border-2 border-control p-4"
          >
            <p id={questionId} className="font-semibold">
              {LOSE}
            </p>
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => {
                  setAsking(false);
                  back.proceed();
                }}
              >
                Leave and discard
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                autoFocus
                onClick={() => setAsking(false)}
              >
                Stay here
              </Button>
            </div>
          </div>
        ) : (
          <Button
            type="submit"
            variant="ghost"
            size="sm"
            // Not `loading`, which would drop keyboard focus.
            aria-disabled={saving}
            className="self-start"
          >
            Save
          </Button>
        )}
        <p role="status" className="text-sm font-semibold empty:sr-only">
          {done ? "Saved." : ""}
        </p>
      </form>
      <Takes talk={talk} takes={takes} progression={progression} />
    </section>
  );
}

/** How the full takes moved. Practice answers aren't runs of the talk. */
function Takes({
  talk: { timeLimitMinSec: min, timeLimitMaxSec: max },
  takes,
  progression,
}: Pick<WrapUpProps, "talk" | "takes" | "progression">) {
  const full = takes.filter((take) => !take.practice);
  const latest = full.at(-1);
  if (!latest) return null;
  return (
    <div className="flex flex-col gap-2 border-t-2 border-line pt-4">
      <h3 className="text-base">Your rehearsals</h3>
      {progression && (
        <ul className="flex flex-col gap-1">
          {DIMENSIONS.map((name) => (
            <li key={name}>
              <span className="font-semibold">{name}:</span>{" "}
              {LEVEL_LABELS[progression.first[name] - 1]}
              {progression.latest && (
                <>
                  {" "}
                  <span aria-hidden="true">→</span>{" "}
                  <span className="sr-only">to </span>
                  {LEVEL_LABELS[progression.latest[name] - 1]}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="tabular-nums">
        {full.length} full {full.length === 1 ? "take" : "takes"}. Latest take:{" "}
        {clockMs(latest.durationMs)}
        {(min !== null || max !== null) &&
          `, ${timeVerdict(latest.durationMs, min, max).text.replace(/^[A-Z]/, (first) => first.toLowerCase())}`}
      </p>
      {progression && progression.fixTitles.length > 0 && (
        <p>
          <span className="font-semibold">What to practise next:</span>{" "}
          {progression.fixTitles.join("; ")}
        </p>
      )}
      {progression?.practise && <PracticeBridge {...progression.practise} />}
    </div>
  );
}
