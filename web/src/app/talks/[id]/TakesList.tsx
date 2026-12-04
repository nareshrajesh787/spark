"use client";

import { unstable_rethrow } from "next/navigation";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type Ref,
} from "react";
import { useIsDesktop } from "@/components/shell/use-is-desktop";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { CloseIcon, PlayIcon, TrashIcon } from "@/components/ui/icons";
import { removeTake } from "@/takes/actions";
import { formatTakeDate } from "@/talks/countdown";
import { clockSeconds } from "@/talks/time";
import { useToday } from "@/talks/use-today";
import { takeName } from "@/takes/take-name";

/** What the browser is told about a take. Never where its audio is stored. */
export type TakeSummary = {
  id: string;
  durationMs: number;
  /** ISO timestamp. */
  createdAt: string;
};

/** A talk's takes, given oldest first and shown newest first. */
export function TakesList({
  takes,
  savedNotice = "",
  silenced = false,
  onCompare,
  compareRef,
}: {
  takes: TakeSummary[];
  /** Announced, with focus moved to the list. */
  savedNotice?: string;
  /** Nothing may play: the microphone is in use, or the list is hidden. */
  silenced?: boolean;
  /** Offers comparing two takes, whose ids it gets oldest first. */
  onCompare?: (ids: [string, string]) => void;
  /** The button that begins comparing, to give focus back to. */
  compareRef?: Ref<HTMLButtonElement>;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [notice, setNotice] = useState(savedNotice);
  const [playing, setPlaying] = useState<string | null>(null);
  /** Takes picked to compare; null when not picking. */
  const [picked, setPicked] = useState<string[] | null>(null);
  const noticeId = useId();
  const pickId = useId();
  const canCompare = onCompare !== undefined && takes.length >= 2;
  const picking = canCompare ? picked : null;
  /** In the list's order, and without any since deleted. */
  const chosen = takes
    .map((take) => take.id)
    .filter((id) => picking?.includes(id));
  if (silenced && playing) setPlaying(null);
  const isDesktop = useIsDesktop();
  const [wasDesktop, setWasDesktop] = useState(isDesktop);
  if (wasDesktop !== isDesktop) {
    setWasDesktop(isDesktop);
    // Once, as the window narrows; playing is still possible afterwards.
    if (!isDesktop) setPlaying(null);
  }
  const [given, setGiven] = useState(savedNotice);
  if (given !== savedNotice) {
    setGiven(savedNotice);
    setNotice(savedNotice);
  }

  useEffect(() => {
    if (!savedNotice) return;
    // Beside the recorder, the user may have moved on to something else.
    const at = document.activeElement;
    if (!at || at === document.body || at.closest("[data-recorder]")) {
      heading.current?.focus();
    }
  }, [savedNotice]);

  function compare() {
    if (chosen.length !== 2) return;
    setPicked(null);
    onCompare?.([chosen[0]!, chosen[1]!]);
  }

  function onDeleted(name: string) {
    setNotice(`${name} deleted.`);
    heading.current?.focus();
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2
          ref={heading}
          tabIndex={-1}
          // Read out when focus arrives, along with the heading.
          aria-describedby={noticeId}
          className="rounded-sm text-xl"
        >
          Takes
        </h2>
        <p id={noticeId} role="status" className="text-sm font-semibold">
          {notice}
        </p>
        {canCompare && (
          <Button
            ref={compareRef}
            variant="ghost"
            size="sm"
            className="ml-auto self-center"
            onClick={() => setPicked(picking ? null : [])}
          >
            {picking ? "Cancel comparing" : "Compare takes"}
          </Button>
        )}
      </div>
      {picking && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p id={pickId} aria-live="polite" className="text-sm font-semibold">
            Choose two takes. {chosen.length} of 2 chosen.
          </p>
          <Button
            size="sm"
            // Not `disabled`, so it can be found before two are chosen.
            aria-disabled={chosen.length !== 2}
            aria-describedby={pickId}
            onClick={compare}
          >
            Show comparison
          </Button>
        </div>
      )}
      {takes.length === 0 ? (
        <p className="rounded-lg border-2 border-dashed border-line p-5 text-muted">
          No takes yet. Your first take is your baseline: the one every later
          take is measured against.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {takes
            .map((take, index) => (
              <TakeRow
                key={take.id}
                take={take}
                name={takeName(index)}
                playing={playing === take.id}
                silenced={silenced}
                pick={
                  picking
                    ? {
                        checked: chosen.includes(take.id),
                        full: chosen.length === 2,
                        onChange: (checked) =>
                          setPicked(
                            checked
                              ? [...chosen, take.id]
                              : chosen.filter((id) => id !== take.id),
                          ),
                      }
                    : null
                }
                onPlay={(play) => setPlaying(play ? take.id : null)}
                onDeleted={onDeleted}
              />
            ))
            .reverse()}
        </ul>
      )}
    </section>
  );
}

function TakeRow({
  take,
  name,
  playing,
  silenced,
  pick,
  onPlay,
  onDeleted,
}: {
  take: TakeSummary;
  name: string;
  playing: boolean;
  silenced: boolean;
  /** Choosing it for comparison, while that is under way. */
  pick: {
    checked: boolean;
    full: boolean;
    onChange: (checked: boolean) => void;
  } | null;
  onPlay: (play: boolean) => void;
  onDeleted: (name: string) => void;
}) {
  const today = useToday();
  const [confirming, setConfirming] = useState(false);
  const trash = useRef<HTMLButtonElement>(null);
  const [broken, setBroken] = useState(false);
  const created = new Date(take.createdAt);

  return (
    <li className="flex flex-col gap-3 rounded-lg bg-surf p-2.5">
      <div className="flex items-center gap-3">
        {pick && (
          <label className="grid size-control-sm shrink-0 cursor-pointer place-items-center has-disabled:cursor-not-allowed">
            <input
              type="checkbox"
              aria-label={`Compare ${name}`}
              checked={pick.checked}
              disabled={pick.full && !pick.checked}
              onChange={(event) => pick.onChange(event.target.checked)}
              className="size-5 cursor-[inherit] accent-block disabled:opacity-55"
            />
          </label>
        )}
        <button
          type="button"
          aria-label={playing ? `Close ${name} player` : `Play ${name}`}
          // Not `disabled`, which would drop keyboard focus.
          aria-disabled={silenced || undefined}
          title={silenced ? "Playback is off while you record" : undefined}
          onClick={() => {
            if (silenced) return;
            setBroken(false);
            onPlay(!playing);
          }}
          className="grid size-control-sm shrink-0 cursor-pointer place-items-center rounded-md bg-block text-onblock ease-out hover:brightness-110 aria-disabled:cursor-not-allowed aria-disabled:opacity-55"
        >
          {playing ? <CloseIcon /> : <PlayIcon />}
        </button>
        <div className="flex min-w-0 flex-1 flex-col">
          <strong>{name}</strong>
          <time dateTime={take.createdAt} className="text-xs text-muted">
            {today ? formatTakeDate(created, today) : " "}
          </time>
        </div>
        <span className="text-base tabular-nums">
          {clockSeconds(Math.floor(take.durationMs / 1000))}
        </span>
        <button
          type="button"
          aria-label={`Delete ${name}`}
          ref={trash}
          aria-expanded={confirming}
          onClick={() => setConfirming(true)}
          className={cx(
            "grid size-control-sm shrink-0 cursor-pointer place-items-center rounded-md text-muted ease-out",
            "hover:bg-ink/10 hover:text-danger",
          )}
        >
          <TrashIcon />
        </button>
      </div>

      {playing && (
        <>
          <audio
            controls
            autoPlay
            src={`/api/takes/${take.id}/audio`}
            aria-label={`${name} recording`}
            onError={() => setBroken(true)}
            className="w-full"
          />
          {broken && (
            <p role="alert" className="px-1 text-sm font-semibold text-danger">
              We couldn’t play this recording. Close the player and try again.
            </p>
          )}
        </>
      )}

      {confirming && (
        <Confirmation
          take={take}
          name={name}
          onCancel={() => {
            setConfirming(false);
            trash.current?.focus();
          }}
          onDeleted={onDeleted}
        />
      )}
    </li>
  );
}

function Confirmation({
  take,
  name,
  onCancel,
  onDeleted,
}: {
  take: TakeSummary;
  name: string;
  onCancel: () => void;
  onDeleted: (name: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const questionId = useId();

  function confirm() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await removeTake(take.id);
        if (result.error) return setError(result.error);
      } catch (thrown) {
        unstable_rethrow(thrown);
        return setError("We couldn’t delete that take. Try again.");
      }
      onDeleted(name);
    });
  }

  return (
    <div
      role="group"
      data-confirmation
      aria-labelledby={questionId}
      className="flex flex-col gap-3 border-t-2 border-line px-1 pt-3 pb-1"
    >
      <p id={questionId} className="text-sm font-semibold">
        Delete {name} and its recording? This can’t be undone.
      </p>
      {!pending && error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button variant="danger" size="sm" loading={pending} onClick={confirm}>
          Yes, delete it
        </Button>
        <Button
          variant="ghost"
          size="sm"
          autoFocus
          disabled={pending}
          onClick={onCancel}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
