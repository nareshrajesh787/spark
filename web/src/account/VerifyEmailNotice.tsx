"use client";

import { useState } from "react";
import { authClient } from "@/auth/auth-client";
import { Button } from "@/components/ui/Button";

export type UnverifiedEmail = {
  address: string;
  /** Feedback waits for it; an older account is only asked. */
  required: boolean;
};

/** Asks for the address to be confirmed, and sends the link again. */
export function VerifyEmailNotice({ address, required }: UnverifiedEmail) {
  const [pending, setPending] = useState(false);
  const [said, setSaid] = useState("");

  async function resend() {
    setPending(true);
    setSaid("");
    try {
      const { error } = await authClient.sendVerificationEmail({
        email: address,
      });
      if (!error) setSaid("Link sent. Check your email.");
      else if (error.status === 429) {
        setSaid("Too many tries. Wait a while, then try again.");
      } else setSaid("We couldn’t send that. Try again.");
    } catch {
      setSaid("We couldn’t send that. Try again.");
    }
    setPending(false);
  }

  return (
    <section
      aria-label="Confirm your email"
      className="flex flex-col items-start gap-2 rounded-lg bg-surf p-4 text-sm text-ink"
    >
      <p className="font-semibold break-words">
        {required
          ? "Confirm your email to get feedback on your takes. You can record and save meanwhile."
          : "Please confirm your email, so you can recover your account."}{" "}
        We send the link to {address}.
      </p>
      <Button variant="ghost" size="sm" loading={pending} onClick={resend}>
        Send the link
      </Button>
      <p role="status" className="font-semibold empty:hidden">
        {said}
      </p>
    </section>
  );
}
