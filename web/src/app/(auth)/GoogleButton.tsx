"use client";

import { useState } from "react";
import { authClient } from "@/auth/auth-client";
import { GENERIC_ERROR } from "./use-auth-form";

export function GoogleButton() {
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    setError(null);
    try {
      const result = await authClient.signIn.social({
        provider: "google",
        // A new user is sent on from here to the date-of-birth step.
        callbackURL: "/talks",
        errorCallbackURL: "/sign-in",
      });
      if (result.error) setError(result.error.message || GENERIC_ERROR);
    } catch {
      setError(GENERIC_ERROR);
    }
  }

  return (
    <>
      <button type="button" onClick={signIn}>
        Continue with Google
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
