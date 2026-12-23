"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

type Result = { error: { message?: string } | null };

export const GENERIC_ERROR = "Something went wrong. Try again.";

export type AuthProblem = {
  message: string;
  /** The name of the input the message is about, if it is about one. */
  field: string | null;
};

/** Submit handling shared by the sign-in and sign-up forms. */
export function useAuthForm(
  send: (field: (name: string) => string) => Promise<Result>,
  /** Which input a refusal is about. */
  locate: (message: string) => string | null,
  /** Where success leads. */
  destination = "/dashboard",
) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [problem, setProblem] = useState<AuthProblem | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!problem?.field) return;
    const input = form.current?.elements.namedItem(problem.field);
    if (input instanceof HTMLElement) input.focus();
  }, [problem]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setProblem(null);
    setPending(true);
    const fail = (message: string, field: string | null) => {
      setProblem({ message, field });
      setPending(false);
    };
    try {
      const result = await send((name) => String(data.get(name) ?? ""));
      if (result.error) {
        const { message } = result.error;
        return message
          ? fail(message, locate(message))
          : fail(GENERIC_ERROR, null);
      }
    } catch {
      return fail(GENERIC_ERROR, null);
    }
    router.push(destination);
    // Drops anything the router cached while signed out.
    router.refresh();
  }

  /** The error to show on the input of this name, announced. */
  const fieldError = (name: string) =>
    problem?.field === name ? problem.message : null;
  const formError = problem && !problem.field ? problem.message : null;

  return { form, fieldError, formError, pending, onSubmit };
}
