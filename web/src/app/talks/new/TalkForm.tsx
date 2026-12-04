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
import { Field } from "@/components/ui/Field";
import { createTalkAction, type CreateTalkState } from "@/talks/actions";
import { parseTalkForm, TALK_FIELDS, type TalkFieldErrors } from "@/talks/form";
import { GOAL_CHIPS, TALK_TYPE_LABELS } from "@/talks/labels";
import { defaultHasQa, TALK_TYPES, type TalkType } from "@/talks/schema";

const LOSE = "Leave without saving? Your new talk will be lost.";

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

/** A pill that stands for a visually hidden radio or checkbox. */
function Chip({
  children,
  ...input
}: React.ComponentProps<"input"> & { children: ReactNode }) {
  return (
    <label className="relative inline-flex min-h-control-sm cursor-pointer items-center rounded-full border-2 border-control bg-surf px-4 py-1.5 text-sm font-semibold ease-out has-checked:border-ink has-checked:bg-ink has-checked:text-bg has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-focus">
      <input
        {...input}
        // Covers the pill, so it stays clickable and scrolls into view.
        className="absolute inset-0 cursor-pointer appearance-none rounded-full opacity-0"
      />
      {children}
    </label>
  );
}

function Group({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-2.5">
      <legend className="mb-2.5 text-xs font-semibold">{legend}</legend>
      {children}
    </fieldset>
  );
}

export function TalkForm() {
  return (
    <BackGuardProvider>
      <SetupForm />
    </BackGuardProvider>
  );
}

function SetupForm() {
  const [state, dispatch, pending] = useActionState<CreateTalkState, FormData>(
    async (_previous, formData) => {
      try {
        return await createTalkAction(formData);
      } catch (error) {
        // The redirect to the new talk arrives this way.
        unstable_rethrow(error);
        return {
          error:
            "We couldn’t save your talk. Check your connection and try again.",
        };
      }
    },
    {},
  );
  /** Problems found before sending; null once a form has been sent. */
  const [found, setFound] = useState<TalkFieldErrors | null>(null);
  const [type, setType] = useState<TalkType>("presentation");
  const [hasQa, setHasQa] = useState(() => defaultHasQa("presentation"));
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
  useNavGuard(typed, LOSE);
  const back = useBackGuard({
    armed: typed,
    held: typed,
    onHeld: () => {
      if (!asking) askedFrom.current = document.activeElement;
      setAsking(true);
    },
    discard: () => {
      for (const name of TYPED) {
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
    if (form.current && hasTyping(form.current)) setTyped(true);
  });
  useEffect(() => noticeEarlyTyping(), []);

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

  return (
    // `post` keeps the script out of the URL if submitted before hydration.
    <form
      ref={form}
      method="post"
      aria-label="New talk"
      noValidate
      onSubmit={onSubmit}
      onChange={(event) => {
        setTyped(hasTyping(event.currentTarget));
        // Carrying on answers a question about leaving.
        setAsking(false);
      }}
      onInput={(event) => {
        const { name } = event.target as HTMLInputElement;
        if (name in reported) setEdited((names) => new Set(names).add(name));
      }}
      // Wide: the script has its own column. Source order, and so keyboard and
      // reading order, stays the narrow layout's.
      className="flex flex-col gap-6 lg:grid lg:grid-cols-2 lg:gap-x-8 xl:grid-cols-[minmax(0,25rem)_minmax(0,1fr)]"
    >
      <Field label="Title" error={errors.title}>
        <input
          name="title"
          required
          maxLength={120}
          autoComplete="off"
          placeholder="e.g. Q3 product pitch"
        />
      </Field>
      <Field label="What is this talk?" error={errors.description}>
        <textarea
          name="description"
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
                setHasQa(defaultHasQa(value));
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
          name="audience"
          maxLength={500}
          autoComplete="off"
          placeholder="Investors, my class, competition judges…"
        />
      </Field>
      {/* Spans the nine blocks of the other column; keep the count right. */}
      <div className="lg:col-start-2 lg:row-span-9 lg:row-start-1">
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

      <Group legend="Delivery goals">
        <div className="flex flex-wrap gap-2">
          {GOAL_CHIPS.map((goal) => (
            <Chip key={goal} type="checkbox" name="goal" value={goal}>
              {goal}
            </Chip>
          ))}
        </div>
        <Field label="Another goal" error={errors.otherGoal}>
          <input
            name="otherGoal"
            maxLength={200}
            autoComplete="off"
            placeholder="e.g. Land the ask"
          />
        </Field>
      </Group>

      <Group legend="Time limit">
        <div className="grid grid-cols-2 items-start gap-3">
          <Field label="Minimum (mm:ss)" error={errors.timeMin}>
            <input name="timeMin" autoComplete="off" placeholder="e.g. 4:00" />
          </Field>
          <Field label="Maximum (mm:ss)" error={errors.timeMax}>
            <input name="timeMax" autoComplete="off" placeholder="e.g. 5:00" />
          </Field>
        </div>
      </Group>

      <Field
        label="Talk date"
        hint="Sets a countdown to the day."
        error={errors.talkDate}
      >
        <input type="date" name="talkDate" min="1900-01-01" />
      </Field>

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
          Create talk
        </Button>
      </div>

      {asking && (
        // Fixed, as Back can come from anywhere on a long page, and the
        // browser puts the scroll back where it was.
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center p-4 lg:left-58">
          <div className="pointer-events-auto w-full max-w-md rounded-lg border-2 border-control bg-surf p-5 text-center">
            {pending ? (
              <p role="alert" className="font-semibold">
                Your talk is still saving. Stay here until it finishes.
              </p>
            ) : (
              <div
                role="group"
                data-confirmation
                aria-labelledby={questionId}
                className="flex flex-col items-center gap-3"
              >
                <p id={questionId} className="font-semibold">
                  {LOSE}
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
  if (control instanceof HTMLElement) control.focus();
}
