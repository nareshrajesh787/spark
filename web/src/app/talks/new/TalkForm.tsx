"use client";

import { unstable_rethrow } from "next/navigation";
import {
  startTransition,
  useActionState,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { BackGuardProvider, useBackGuard } from "@/components/shell/back-guard";
import { useNavGuard } from "@/components/shell/nav-guard";
import { useUnloadWarning } from "@/components/shell/use-unload-warning";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cx } from "@/components/ui/cx";
import { Field } from "@/components/ui/Field";
import { Summary } from "@/components/ui/Summary";
import {
  createTalkAction,
  updateTalkAction,
  type CreateTalkState,
} from "@/talks/actions";
import { parseTalkForm, TALK_FIELDS, type TalkFieldErrors } from "@/talks/form";
import { focusHeadingNext } from "@/talks/heading-focus";
import { GOAL_CHIPS, TALK_TYPE_LABELS } from "@/talks/labels";
import {
  defaultHasQa,
  TALK_TYPES,
  type TalkInput,
  type TalkType,
} from "@/talks/schema";
import { clockSeconds } from "@/talks/time";

/** A talk being edited. Its script has its own editor, so isn't here. */
export type EditedTalk = Omit<TalkInput, "script"> & { id: string };

const LOSE = "Leave without saving? Your new talk will be lost.";
const LOSE_CHANGES = "Leave without saving? Your changes will be lost.";

const DETAILS = [
  "title",
  "description",
  "type",
  "audience",
  "goals",
  "timeLimitMinSec",
  "timeLimitMaxSec",
  "talkDate",
  "hasQa",
] as const;

/** Goals come back from the form in its own order. */
const comparable = (value: unknown) =>
  JSON.stringify(Array.isArray(value) ? [...new Set(value)].sort() : value);

/** Whether any control holds something other than what it was given. */
function touched(form: HTMLFormElement) {
  const lines = (text: string) => text.replace(/\r\n/g, "\n");
  return [...form.elements].some((control) => {
    if (control instanceof HTMLTextAreaElement) {
      return lines(control.value) !== lines(control.defaultValue);
    }
    if (!(control instanceof HTMLInputElement)) return false;
    return control.type === "checkbox" || control.type === "radio"
      ? control.checked !== control.defaultChecked
      : control.value !== control.defaultValue;
  });
}

/** Whether the form no longer says what the talk does. */
function differs(form: HTMLFormElement, talk: EditedTalk) {
  const parsed = parseTalkForm(new FormData(form));
  return (
    !parsed.ok ||
    DETAILS.some(
      (key) => comparable(parsed.input[key]) !== comparable(talk[key]),
    )
  );
}

const isGoalChip = (goal: string) =>
  (GOAL_CHIPS as readonly string[]).includes(goal);

/** The fields that are typed into. Anything in one would be missed. */
const TYPED = [
  "title",
  "description",
  "audience",
  "script",
  "otherGoal",
  "timeMin",
  "timeMax",
  "talkDate",
] as const;

const hasTyping = (form: HTMLFormElement) => {
  const data = new FormData(form);
  return TYPED.some((name) => String(data.get(name) ?? "").trim());
};

function Group({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-2.5">
      <legend className="mb-2.5 text-xs font-semibold">{legend}</legend>
      {children}
    </fieldset>
  );
}

/** Sets up a new talk, or edits the details of `talk`. */
export function TalkForm({ talk }: { talk?: EditedTalk }) {
  return (
    <BackGuardProvider>
      <SetupForm talk={talk} />
    </BackGuardProvider>
  );
}

function SetupForm({ talk }: { talk?: EditedTalk }) {
  const lose = talk ? LOSE_CHANGES : LOSE;
  const [otherGoal = "", ...moreGoals] =
    talk?.goals.filter((goal) => !isGoalChip(goal)) ?? [];
  const clock = (seconds: number | null | undefined) =>
    seconds == null ? "" : clockSeconds(seconds);
  const unsaved = (form: HTMLFormElement) =>
    talk ? differs(form, talk) : hasTyping(form);
  const [state, dispatch, pending] = useActionState<CreateTalkState, FormData>(
    async (_previous, formData) => {
      try {
        return await (talk
          ? updateTalkAction(talk.id, formData)
          : createTalkAction(formData));
      } catch (error) {
        // The redirect to the new talk arrives this way.
        unstable_rethrow(error);
        return {
          error: `We couldn’t save your ${talk ? "changes" : "talk"}. Check your connection and try again.`,
        };
      }
    },
    {},
  );
  /** Problems found before sending; null once a form has been sent. */
  const [found, setFound] = useState<TalkFieldErrors | null>(null);
  const [type, setType] = useState<TalkType>(talk?.type ?? "presentation");
  const [hasQa, setHasQa] = useState(
    () => talk?.hasQa ?? defaultHasQa("presentation"),
  );
  const form = useRef<HTMLFormElement>(null);
  const qaHintId = useId();
  /** Fields changed since the last attempt, whose errors no longer apply. */
  const [edited, setEdited] = useState<ReadonlySet<string>>(new Set());
  const [typed, setTyped] = useState(false);
  /** Browser Back was pressed with something typed. */
  const [asking, setAsking] = useState(false);
  const askedFrom = useRef<Element | null>(null);
  const questionId = useId();
  useUnloadWarning(typed);
  useNavGuard(typed, lose);
  const back = useBackGuard({
    armed: typed,
    held: typed,
    onHeld: () => {
      if (!asking) askedFrom.current = document.activeElement;
      setAsking(true);
    },
    discard: () => {
      // A new talk's fields are emptied; an edited one's are simply left.
      for (const name of talk ? [] : TYPED) {
        const control = form.current?.elements.namedItem(name);
        if (control) (control as HTMLInputElement).value = "";
      }
      setTyped(false);
      setAsking(false);
    },
  });
  const reported = pending ? {} : (found ?? state.errors ?? {});
  const errors: TalkFieldErrors = Object.fromEntries(
    Object.entries(reported).filter(([name]) => !edited.has(name)),
  );

  /** Text can be typed before the page is interactive, unseen by `onChange`. */
  const noticeEarlyTyping = useEffectEvent(() => {
    const filled = form.current;
    if (filled && (!talk || touched(filled)) && unsaved(filled)) setTyped(true);
  });
  useEffect(() => noticeEarlyTyping(), []);

  /** A link to the edit page can ask for a field. */
  useEffect(() => {
    if (window.location.hash === "#audience") {
      document.getElementById("audience")?.focus();
    }
  }, []);

  useEffect(() => focusFirst(form.current, found), [found]);
  useEffect(() => focusFirst(form.current, state.errors), [state]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setAsking(false);
    const data = new FormData(event.currentTarget);
    const parsed = parseTalkForm(data);
    setEdited(new Set());
    if (!parsed.ok) return setFound(parsed.errors);
    setFound(null);
    if (talk) focusHeadingNext();
    // Sent this way, not as the form's `action`, which would empty the fields.
    startTransition(() => dispatch(data));
  }

  function stay() {
    setAsking(false);
    const from = askedFrom.current;
    if (from instanceof HTMLElement && from !== document.body) {
      return from.focus();
    }
    // Nothing had focus, so the page mustn't jump for want of somewhere.
    form.current
      ?.querySelector<HTMLElement>("[type=submit]")
      ?.focus({ preventScroll: true });
  }

  /** Everything that can be left out. */
  const rest = (
    <>
      <Field label="What is this talk?" error={errors.description}>
        <textarea
          name="description"
          defaultValue={talk?.description}
          rows={3}
          maxLength={2000}
          placeholder="A sentence or two is plenty."
        />
      </Field>

      <Group legend="Type">
        <div className="flex flex-wrap gap-2">
          {TALK_TYPES.map((value) => (
            <Chip
              key={value}
              type="radio"
              name="type"
              value={value}
              checked={type === value}
              onChange={() => {
                setType(value);
                setHasQa(
                  value === talk?.type ? talk.hasQa : defaultHasQa(value),
                );
              }}
            >
              {TALK_TYPE_LABELS[value]}
            </Chip>
          ))}
        </div>
      </Group>

      <label className="flex min-h-control-md cursor-pointer items-center justify-between gap-4 rounded-lg bg-surf px-4 py-3">
        <span className="flex flex-col">
          <span className="font-semibold">Q&A after the talk</span>
          <span id={qaHintId} aria-hidden="true" className="text-xs text-muted">
            Set from the type. Change it if yours differs.
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          name="hasQa"
          checked={hasQa}
          onChange={(event) => setHasQa(event.target.checked)}
          aria-label="Q&A after the talk"
          aria-describedby={qaHintId}
          className="switch"
        />
      </label>

      <Field label="Audience" error={errors.audience}>
        <input
          id="audience"
          name="audience"
          defaultValue={talk?.audience}
          maxLength={500}
          autoComplete="off"
          placeholder="Investors, my class, competition judges…"
        />
      </Field>
      {/* Spans the seven blocks of the other column; keep the count right. */}
      {!talk && (
        <div className="lg:col-start-2 lg:row-span-7 lg:row-start-1">
          {/* Stays beside the details while they scroll. */}
          <div className="lg:sticky lg:top-6">
            <Field
              label="Script or outline"
              hint="Paste it in, as rough or as finished as it is."
              error={errors.script}
            >
              <textarea
                name="script"
                rows={10}
                maxLength={50_000}
                className="lg:h-[calc(100dvh-15rem)] lg:max-h-[48rem] lg:min-h-80 lg:p-5! lg:text-lg! lg:leading-8!"
              />
            </Field>
          </div>
        </div>
      )}

      <Group legend="Delivery goals">
        <div className="flex flex-wrap gap-2">
          {GOAL_CHIPS.map((goal) => (
            <Chip
              key={goal}
              type="checkbox"
              name="goal"
              value={goal}
              defaultChecked={talk?.goals.includes(goal)}
            >
              {goal}
            </Chip>
          ))}
        </div>
        {moreGoals.map((goal, index) => (
          <input key={index} type="hidden" name="goal" value={goal} />
        ))}
        <Field label="Another goal" error={errors.otherGoal}>
          <input
            name="otherGoal"
            defaultValue={otherGoal}
            maxLength={200}
            autoComplete="off"
            placeholder="e.g. Land the ask"
          />
        </Field>
      </Group>

      <Group legend="Time limit">
        <div className="grid grid-cols-2 items-start gap-3">
          <Field label="Minimum (mm:ss)" error={errors.timeMin}>
            <input
              name="timeMin"
              defaultValue={clock(talk?.timeLimitMinSec)}
              autoComplete="off"
              placeholder="e.g. 4:00"
            />
          </Field>
          <Field label="Maximum (mm:ss)" error={errors.timeMax}>
            <input
              name="timeMax"
              defaultValue={clock(talk?.timeLimitMaxSec)}
              autoComplete="off"
              placeholder="e.g. 5:00"
            />
          </Field>
        </div>
      </Group>

      <Field
        label="Talk date"
        hint="Sets a countdown to the day."
        error={errors.talkDate}
      >
        <input
          type="date"
          name="talkDate"
          defaultValue={talk?.talkDate ?? ""}
          min="1900-01-01"
        />
      </Field>
    </>
  );

  return (
    // `post` keeps the script out of the URL if submitted before hydration.
    <form
      ref={form}
      method="post"
      aria-label={talk ? "Talk details" : "New talk"}
      noValidate
      onSubmit={onSubmit}
      onChange={(event) => {
        setTyped(unsaved(event.currentTarget));
        // Carrying on answers a question about leaving.
        setAsking(false);
      }}
      onInput={(event) => {
        const { name } = event.target as HTMLInputElement;
        if (name in reported) setEdited((names) => new Set(names).add(name));
      }}
      className={cx("flex flex-col gap-6", !talk && "lg:*:max-w-xl")}
    >
      <Field label="Title" error={errors.title}>
        <input
          name="title"
          defaultValue={talk?.title}
          required
          maxLength={120}
          autoComplete="off"
          placeholder="e.g. Q3 product pitch"
        />
      </Field>
      {talk ? (
        rest
      ) : (
        // Folded away, so that a title is visibly all it takes.
        <details className="group rounded-lg border-2 border-line px-4 lg:open:max-w-none">
          <Summary className="font-semibold">Add details (optional)</Summary>
          {/* Wide: the script has its own column. Source order, and so
              keyboard and reading order, stays the narrow layout's. */}
          <div className="flex flex-col gap-6 pt-2 pb-5 lg:grid lg:grid-cols-2 lg:gap-x-8 xl:grid-cols-[minmax(0,23rem)_minmax(0,1fr)]">
            {rest}
          </div>
        </details>
      )}

      <div className="flex flex-col gap-6">
        {/* Removed while retrying, so a repeated failure is announced again. */}
        {!pending && state.error && (
          <p role="alert" className="text-sm font-semibold text-danger">
            {state.error}
          </p>
        )}
        {!pending && state.signedOut && (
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
        <Button type="submit" size="lg" loading={pending}>
          {talk ? "Save changes" : "Create talk"}
        </Button>
      </div>

      {asking && (
        // Fixed, as Back can come from anywhere on a long page, and the
        // browser puts the scroll back where it was.
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center p-4 lg:left-58">
          <div className="pointer-events-auto w-full max-w-md rounded-lg border-2 border-control bg-surf p-5 text-center">
            {pending ? (
              <p role="alert" className="font-semibold">
                {talk ? "Your changes are" : "Your talk is"} still saving. Stay
                here until it finishes.
              </p>
            ) : (
              <div
                role="group"
                data-confirmation
                aria-labelledby={questionId}
                className="flex flex-col items-center gap-3"
              >
                <p id={questionId} className="font-semibold">
                  {lose}
                </p>
                <div className="flex flex-wrap justify-center gap-3">
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    onClick={back.proceed}
                  >
                    Leave and discard
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    autoFocus
                    onClick={stay}
                  >
                    Stay here
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </form>
  );
}

function focusFirst(
  form: HTMLFormElement | null,
  errors: TalkFieldErrors | null | undefined,
) {
  const field = errors && TALK_FIELDS.find((name) => errors[name]);
  if (!field) return;
  const control = form?.elements.namedItem(field);
  if (!(control instanceof HTMLElement)) return;
  const folded = control.closest("details");
  if (folded) folded.open = true;
  control.focus();
}
