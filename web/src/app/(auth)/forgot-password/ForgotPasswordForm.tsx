"use client";

import { useState, type FormEvent } from "react";
import { authClient } from "@/auth/auth-client";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { focusOnMount, Notice } from "../AuthShell";
import { GENERIC_ERROR } from "../use-auth-form";

export const TOO_MANY = "Too many tries. Wait a while, then try again.";

export function ForgotPasswordForm() {
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email"));
    setPending(true);
    setError(null);
    try {
      const result = await authClient.requestPasswordReset({
        email,
        redirectTo: "/reset-password",
      });
      if (!result.error) return setSent(true);
      setError(result.error.status === 429 ? TOO_MANY : GENERIC_ERROR);
    } catch {
      setError(GENERIC_ERROR);
    }
    setPending(false);
  }

  if (sent) {
    // The same whether or not there is an account.
    return (
      <div ref={focusOnMount} tabIndex={-1} className="rounded-lg">
        <Notice>
          If there is an account for that address, we’ve sent it a link. It
          works for an hour.
        </Notice>
      </div>
    );
  }
  return (
    <form
      method="post"
      aria-label="Reset your password"
      onSubmit={onSubmit}
      className="flex flex-col gap-3"
    >
      <Field label="Email">
        <input type="email" name="email" autoComplete="email" required />
      </Field>
      {error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" loading={pending} className="mt-2">
        Send a reset link
      </Button>
    </form>
  );
}
