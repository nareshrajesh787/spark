"use client";

import { unstable_rethrow } from "next/navigation";
import {
  startTransition,
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { createTalkAction, type CreateTalkState } from "@/talks/actions";
import { parseTalkForm, TALK_FIELDS, type TalkFieldErrors } from "@/talks/form";
import { GOAL_CHIPS, TALK_TYPE_LABELS } from "@/talks/labels";
import { defaultHasQa, TALK_TYPES, type TalkType } from "@/talks/schema";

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
  const reported = pending ? {} : (found ?? state.errors ?? {});
  const errors: TalkFieldErrors = Object.fromEntries(
    Object.entries(reported).filter(([name]) => !edited.has(name)),
  );

  useEffect(() => focusFirst(form.current, found), [found]);
  useEffect(() => focusFirst(form.current, state.errors), [state]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const parsed = parseTalkForm(data);
    setEdited(new Set());
    if (!parsed.ok) return setFound(parsed.errors);
    setFound(null);
    // Sent this way, not as the form's `action`, which would empty the fields.
    startTransition(() => dispatch(data));
  }

  return (
    // `post` keeps the script out of the URL if submitted before hydration.
    <form
      ref={form}
      method="post"
      aria-label="New talk"
      noValidate
      onSubmit={onSubmit}
      onInput={(event) => {
        const { name } = event.target as HTMLInputElement;
        if (name in reported) setEdited((names) => new Set(names).add(name));
      }}
      className="flex flex-col gap-6"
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
      <Field
        label="Script or outline"
        hint="Paste it in, as rough or as finished as it is."
        error={errors.script}
      >
        <textarea name="script" rows={10} maxLength={50_000} />
      </Field>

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

      {/* Removed while retrying, so a repeated failure is announced again. */}
      {!pending && state.error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {state.error}
        </p>
      )}
      <Button type="submit" size="lg" loading={pending}>
        Create talk
      </Button>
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
