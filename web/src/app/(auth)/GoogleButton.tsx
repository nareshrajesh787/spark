"use client";

import { useState } from "react";
import { authClient } from "@/auth/auth-client";
import { Button } from "@/components/ui/Button";
import { GENERIC_ERROR } from "./use-auth-form";

export function GoogleButton() {
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    setError(null);
    try {
      const result = await authClient.signIn.social({
        provider: "google",
        // A new user is sent on from here to the date-of-birth step.
        callbackURL: "/dashboard",
        errorCallbackURL: "/sign-in",
      });
      if (result.error) setError(result.error.message || GENERIC_ERROR);
    } catch {
      setError(GENERIC_ERROR);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Button type="button" variant="ghost" size="lg" onClick={signIn}>
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
          <path
            fill="currentColor"
            d="M9 7.4h8.4c.1.5.2 1.1.2 1.8 0 5.1-3.4 8.8-8.6 8.8a9 9 0 0 1 0-18c2.4 0 4.5.9 6 2.4l-2.5 2.4A5 5 0 0 0 9 3.600a5.400 5.400 0 0 0 0 10.800c2.700 0 4.600-1.600 5-3.800H9z"
          />
        </svg>
        Continue with Google
      </Button>
      {error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
