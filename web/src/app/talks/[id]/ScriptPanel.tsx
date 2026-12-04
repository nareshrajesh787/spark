"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { useNavGuard } from "@/components/shell/nav-guard";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { saveScript } from "@/talks/actions";
import { readTimeSeconds, wordCount } from "@/talks/read-time";
import { scriptProblem } from "@/talks/schema";
import { clockSeconds } from "@/talks/time";
import { useBackGuard } from "@/components/shell/back-guard";
import type { TalkSummary } from "./TalkScreen";
import { useUnloadWarning } from "@/components/shell/use-unload-warning";

const LOSE = "Leave without saving? Your script changes will be lost.";
const DISCARD = "Discard your changes to the script?";
const FAILED = "We couldn’t save your script. Try again.";

type Draft = {
  /** The script as it was when editing began. */
  from: string;
  text: string;
};

/**
 * The talk's script, to read from while recording, and to edit in place. For
 * wide windows, though an open editor survives a narrowing one.
 */
export function ScriptPanel({
  talk,
  onStateChange,
}: {
  talk: TalkSummary;
  onStateChange?: (state: { editing: boolean; unsaved: boolean }) => void;
}) {
  const router = useRouter();
  const headingId = useId();
  const questionId = useId();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  /** What asked to throw the changes away: Cancel, or browser Back. */
  const [asking, setAsking] = useState<"cancel" | "back" | null>(null);
  /** Saved here, and shown until the page's own copy catches up. */
  const [saved, setSaved] = useState<Draft | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);

  const script = saved && talk.script === saved.from ? saved.text : talk.script;
  const editing = draft !== null;
  const unsaved = draft !== null && draft.text !== draft.from;
  const words = wordCount(draft?.text ?? script);
  const count = `${words.toLocaleString("en-US")} ${words === 1 ? "word" : "words"}, about ${clockSeconds(readTimeSeconds(words))} aloud`;
  const problem = draft && scriptProblem(draft.text);

  useUnloadWarning(unsaved);
  useNavGuard(unsaved, LOSE);
  const back = useBackGuard({
    armed: unsaved,
    held: unsaved,
    onHeld: () => setAsking("back"),
    discard: close,
    // Not a string while saving, so no text typed can pass for it.
    work: saving || draft?.text,
  });

  const report = useEffectEvent(() => onStateChange?.({ editing, unsaved }));
  useLayoutEffect(() => report(), [editing, unsaved]);

  useEffect(() => {
    if (editing) textarea.current?.focus();
  }, [editing]);

  function close() {
    setDraft(null);
    setSaving(false);
    setError(null);
    setSignedOut(false);
    setAsking(null);
  }

  function closeAndRefocus() {
    // Closed first, so the button is there to take focus.
    flushSync(close);
    editButton.current?.focus();
  }

  function edit() {
    setSaved(null);
    setDraft({ from: script, text: script });
  }

  function confirmDiscard() {
    if (asking === "cancel") return closeAndRefocus();
    // Kept until anything else on the page has been asked about too.
    setAsking(null);
    back.proceed();
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!draft || saving) return;
    if (problem) return textarea.current?.focus();
    if (!unsaved) return closeAndRefocus();
    setSaving(true);
    setError(null);
    setSignedOut(false);
    setAsking(null);
    const result = await saveScript(talk.id, draft.text).catch(() => ({
      ok: false as const,
      error: FAILED,
      signedOut: undefined,
    }));
    if (!result.ok) {
      setSaving(false);
      setError(result.error);
      setSignedOut(result.signedOut ?? false);
      return;
    }
    // Still "saving" until the history entry is used up, so nothing changes.
    back.leave(() => {
      setSaved({ from: talk.script, text: draft.text });
      closeAndRefocus();
      router.refresh();
    });
  }

  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-lg bg-surf p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 id={headingId} className="text-xl">
            Script
          </h2>
          {!editing && words > 0 && (
            <p className="text-sm text-muted tabular-nums">{count}</p>
          )}
        </div>
        {!editing && (
          <Button ref={editButton} variant="ghost" size="sm" onClick={edit}>
            Edit script
          </Button>
        )}
      </div>
      {/* Not a "status": the page's one is the takes list's. */}
      <p aria-live="polite" className="text-sm font-semibold empty:sr-only">
        {saved && !editing ? "Script saved." : ""}
      </p>

      {draft ? (
        <form onSubmit={save} className="flex flex-col gap-3">
          <Field
            label="Script or outline"
            hint={<span className="tabular-nums">{count}</span>}
            error={problem}
          >
            <textarea
              ref={textarea}
              rows={12}
              value={draft.text}
              readOnly={saving}
              onChange={(event) => {
                setDraft({ ...draft, text: event.target.value });
                setError(null);
                setSignedOut(false);
                // Typing on answers a question about throwing it away.
                setAsking(null);
              }}
              className="max-h-[70dvh] min-h-48 text-lg! leading-8!"
            />
          </Field>
          {!saving && error && (
            <p role="alert" className="text-sm font-semibold text-danger">
              {error}
            </p>
          )}
          {!saving && signedOut && (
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
          {asking && saving && (
            <p role="alert" className="text-sm font-semibold">
              Your script is still saving. Stay here until it finishes.
            </p>
          )}
          {asking && unsaved && !saving ? (
            <div
              role="group"
              data-confirmation
              aria-labelledby={questionId}
              className="flex flex-col gap-3 rounded-lg border-2 border-control p-4"
            >
              <p id={questionId} className="font-semibold">
                {asking === "back" ? LOSE : DISCARD}
              </p>
              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={confirmDiscard}
                >
                  {asking === "back" ? "Leave and discard" : "Discard changes"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  autoFocus
                  onClick={() => {
                    setAsking(null);
                    textarea.current?.focus();
                  }}
                >
                  {asking === "back" ? "Stay here" : "Keep editing"}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-3">
              <Button type="submit" size="sm" loading={saving}>
                {saving ? "Saving…" : "Save script"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={saving}
                onClick={() =>
                  unsaved ? setAsking("cancel") : closeAndRefocus()
                }
              >
                Cancel
              </Button>
            </div>
          )}
        </form>
      ) : words > 0 ? (
        // Scrolls by itself, so a long script doesn't push the recorder away.
        <div
          role="region"
          aria-labelledby={headingId}
          tabIndex={0}
          className="max-h-[max(18rem,calc(100dvh-15rem))] overflow-y-auto rounded-sm"
        >
          <p className="max-w-prose text-lg leading-8 whitespace-pre-wrap wrap-anywhere">
            {script}
          </p>
        </div>
      ) : (
        <p className="rounded-lg border-2 border-dashed border-line p-5 text-muted">
          No script or outline yet. You can still record: speak from memory or
          your own notes.
        </p>
      )}
    </section>
  );
}
