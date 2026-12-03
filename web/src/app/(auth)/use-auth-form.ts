"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

type Result = { error: { message?: string } | null };

export const GENERIC_ERROR = "Something went wrong. Try again.";

/** Submit handling shared by the sign-in and sign-up forms. */
export function useAuthForm(
  send: (field: (name: string) => string) => Promise<Result>,
) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError(null);
    setPending(true);
    try {
      const result = await send((name) => String(data.get(name) ?? ""));
      if (result.error) {
        setError(result.error.message || GENERIC_ERROR);
        setPending(false);
        return;
      }
    } catch {
      setError(GENERIC_ERROR);
      setPending(false);
      return;
    }
    router.push("/talks");
    // Drops anything the router cached while signed out.
    router.refresh();
  }

  return { error, pending, onSubmit };
}
