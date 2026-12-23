"use client";

// The questions an audience may ask, and a way to practise each.
import { useId, useState } from "react";
import { DAILY_QUESTION_PREDICTIONS } from "@/analysis/allowance";
import type { Question } from "@/analysis/questions";
import { missingForQuestions } from "@/analysis/questions-inputs";
import { GuardedLink } from "@/components/shell/nav-guard";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { when } from "./analysis/format";

const SIGNED_OUT =
  "You’ve been signed out. Sign in in another tab, then try again.";
const FAILED = "We couldn’t get questions just now. Try again.";
const UNVERIFIED =
  "Confirm your email first. You can send the link again from Settings.";

const DIFFICULTY: Record<Question["difficulty"], string> = {
  friendly: "Friendly",
  pointed: "Pointed",
  hard: "Hard",
};

function refusal(code: unknown, retryAfter: unknown): string {
  const at = new Date(String(retryAfter));
  if (code === "monthly-cap") {
    // Within a day: held only by work under way. Otherwise next month.
    const soon = at.getTime() - Date.now() < 24 * 60 * 60_000;
    return `Spark has used this month’s budget. Ask again ${soon ? `after ${when(at)}` : `from ${at.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}`}.`;
  }
  return `You’ve had today’s ${DAILY_QUESTION_PREDICTIONS} sets of questions. Ask again after ${when(at)}.`;
}

/**
 * A talk's questions and the request for new ones. Kept by the page, so that a
 * request under way outlasts the section being moved or remounted.
 */
export function useQuestions(talkId: string, initial: Question[]) {
  const [questions, setQuestions] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function predict() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/talks/${talkId}/questions`, {
        method: "POST",
      });
      if (response.ok) setQuestions((await response.json()).questions);
      else if (response.status === 401) setError(SIGNED_OUT);
      else if (response.status === 429) {
        const body = await response.json();
        setError(refusal(body.code, body.retryAfter));
      } else if (response.status === 403) {
        const body = await response.json();
        setError(body.code === "email-unverified" ? UNVERIFIED : FAILED);
      } else setError(FAILED);
    } catch {
      setError(FAILED);
    }
    setPending(false);
  }

  return { questions, pending, error, predict };
}

export function Questions({
  talk,
  questions,
  pending,
  error,
  predict,
  blocked,
  onPractise,
}: ReturnType<typeof useQuestions> & {
  talk: { id: string; script: string; description: string; audience: string };
  /** Why practising has to wait, if it does. */
  blocked: string | null;
  onPractise: (question: string) => void;
}) {
  const missing = missingForQuestions(talk);
  const count = questions.length;
  const blockedId = useId();

  return (
    <section
      aria-labelledby="likely-questions"
      className="flex flex-col gap-4 rounded-lg bg-surf p-5 wrap-anywhere"
    >
      <h2 id="likely-questions" className="text-xl">
        Likely questions
      </h2>
      {/* Announced: the list itself appears without moving focus. */}
      <p role="status" className="sr-only">
        {pending ? "Thinking of questions…" : ""}
        {!pending && count > 0 ? `${count} questions ready.` : ""}
      </p>

      {count > 0 && blocked && (
        <p id={blockedId} className="text-sm text-muted">
          {blocked}
        </p>
      )}

      {count > 0 ? (
        <ol className="flex flex-col gap-3">
          {questions.map(({ question, why, difficulty }, index) => (
            <li
              key={index}
              className="flex flex-col items-start gap-2 rounded-md border-2 border-line p-4"
            >
              <Badge>{DIFFICULTY[difficulty]}</Badge>
              <p className="max-w-prose font-semibold">{question}</p>
              <p className="max-w-prose text-sm text-muted">{why}</p>
              <Button
                variant="ghost"
                size="sm"
                // Not `disabled`, which would drop keyboard focus.
                aria-disabled={blocked !== null}
                aria-describedby={blocked ? blockedId : undefined}
                aria-label={`Practise this one: ${question}`}
                onClick={() => {
                  if (blocked === null) onPractise(question);
                }}
              >
                Practise this one
              </Button>
            </li>
          ))}
        </ol>
      ) : (
        missing.length === 0 && (
          <p className="max-w-prose text-muted">
            See what your audience may ask, then practise your answers aloud.
          </p>
        )
      )}
      {missing.includes("material") && (
        <p className="max-w-prose">
          Add a script or outline to get likely questions.
        </p>
      )}
      {missing.includes("audience") && (
        <div className="flex flex-col items-start gap-2">
          <p className="max-w-prose">
            Likely questions need an audience, and this talk has none.
          </p>
          <GuardedLink
            href={`/talks/${talk.id}/edit#audience`}
            className={buttonClasses({ variant: "ghost", size: "sm" })}
          >
            Add an audience
          </GuardedLink>
        </div>
      )}

      {error && (
        <p role="alert" className="font-semibold text-danger">
          {error}
        </p>
      )}
      {missing.length === 0 && (
        <Button
          variant={count > 0 ? "ghost" : "primary"}
          // Not `loading`, which disables it and so drops keyboard focus.
          // `predict` ignores a second press.
          aria-disabled={pending}
          aria-busy={pending || undefined}
          className="self-start"
          onClick={() => void predict()}
        >
          {pending
            ? "Thinking…"
            : count > 0
              ? "New questions"
              : "Predict questions"}
        </Button>
      )}
    </section>
  );
}
