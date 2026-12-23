"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { giveConsent } from "./actions";
import { CONSENT_VERSION } from "./version";

const LINK =
  "inline-flex min-h-control-sm items-center rounded-md px-2 font-semibold underline underline-offset-4";

/**
 * Stands where the recorder will be until the account has agreed. The box is
 * never ticked for anyone.
 */
export function ConsentGate({ onAgreed }: { onAgreed: () => void }) {
  const [agreed, setAgreed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!agreed) return;
    setPending(true);
    setError(null);
    try {
      const result = await giveConsent(CONSENT_VERSION);
      if (!result.error) return onAgreed();
      setError(result.error);
    } catch {
      setError("We couldn’t save that. Try again.");
    }
    setPending(false);
  }

  return (
    <form
      onSubmit={submit}
      aria-label="Before your first recording"
      className="flex w-full max-w-sm flex-col items-center gap-3 rounded-lg bg-surf p-4 text-left"
    >
      <h3 className="self-start text-xl">Before your first recording</h3>
      <p className="self-start text-sm">
        Your voice is stored privately until you delete it. When feedback is on,
        other companies process it to write it down and judge it. The coach is
        an AI, not a person.
      </p>
      {/* New tabs, so nothing here is lost. */}
      <p className="flex flex-wrap gap-2 self-start text-sm">
        <a href="/privacy" target="_blank" className={LINK}>
          Privacy (new tab)
        </a>
        <a href="/terms" target="_blank" className={LINK}>
          Terms (new tab)
        </a>
      </p>
      <label className="flex min-h-control-sm cursor-pointer items-start gap-3 py-2 text-sm font-semibold">
        <input
          type="checkbox"
          required
          checked={agreed}
          onChange={(event) => setAgreed(event.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-coral"
        />
        I am 18 or older, I agree to the terms, and I agree to my recordings
        being handled as the privacy page says.
      </label>
      {error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}
      <Button type="submit" loading={pending}>
        Agree and continue
      </Button>
    </form>
  );
}
