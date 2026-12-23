"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { authClient } from "@/auth/auth-client";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { focusOnMount, LINK_SPENT, Notice } from "../AuthShell";
import { GENERIC_ERROR } from "../use-auth-form";

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [spent, setSpent] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const newPassword = String(
      new FormData(event.currentTarget).get("password"),
    );
    setPending(true);
    setError(null);
    try {
      const result = await authClient.resetPassword({ newPassword, token });
      if (!result.error) return router.push("/sign-in?reset=done");
      if (result.error.code === "INVALID_TOKEN") return setSpent(true);
      setError(result.error.message || GENERIC_ERROR);
    } catch {
      setError(GENERIC_ERROR);
    }
    setPending(false);
  }

  if (spent) {
    return (
      <div ref={focusOnMount} tabIndex={-1} className="rounded-lg">
        <Notice tone="alert">{LINK_SPENT}</Notice>
      </div>
    );
  }
  return (
    <form
      method="post"
      aria-label="Set your password"
      onSubmit={onSubmit}
      className="flex flex-col gap-3"
    >
      <Field label="New password" error={error}>
        <input
          type="password"
          name="password"
          autoComplete="new-password"
          placeholder="At least 8 characters"
          minLength={8}
          required
        />
      </Field>
      <Button type="submit" size="lg" loading={pending} className="mt-2">
        Save new password
      </Button>
    </form>
  );
}
