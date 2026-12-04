"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState, useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { removeTalk, type RemoveTalkState } from "./actions";

/**
 * "Delete talk", with a confirmation step. Place it on a `bg` or `surf`
 * surface, since it can show error text.
 */
export function DeleteTalkButton({ talkId }: { talkId: string }) {
  const [step, setStep] = useState<"idle" | "confirming" | "cancelled">("idle");

  if (step !== "confirming") {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="self-start"
        // Returns focus here after cancelling.
        autoFocus={step === "cancelled"}
        onClick={() => setStep("confirming")}
      >
        Delete talk
      </Button>
    );
  }

  return <Confirmation talkId={talkId} onCancel={() => setStep("cancelled")} />;
}

/** Holds the attempt's outcome, so cancelling forgets an earlier failure. */
function Confirmation({
  talkId,
  onCancel,
}: {
  talkId: string;
  onCancel: () => void;
}) {
  const [state, action, pending] = useActionState<RemoveTalkState, FormData>(
    async (previous, formData) => {
      try {
        return await removeTalk(previous, formData);
      } catch (error) {
        // The redirect to the talks list arrives this way.
        unstable_rethrow(error);
        return { error: "We couldn’t delete that talk. Try again." };
      }
    },
    {},
  );
  const questionId = useId();

  return (
    <div
      role="group"
      data-confirmation
      aria-labelledby={questionId}
      className="flex flex-col gap-3"
    >
      <p id={questionId} className="font-semibold">
        Delete this talk and all its recordings? This can’t be undone.
      </p>
      {/* Removed while retrying, so a repeated failure is announced again. */}
      {!pending && state.error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {state.error}
        </p>
      )}
      <form action={action} className="flex flex-wrap gap-3">
        <input type="hidden" name="talkId" value={talkId} />
        <Button type="submit" variant="danger" size="sm" loading={pending}>
          Yes, delete it
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          autoFocus
          disabled={pending}
          onClick={onCancel}
        >
          Cancel
        </Button>
      </form>
    </div>
  );
}
