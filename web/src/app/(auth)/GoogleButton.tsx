"use client";

import { authClient } from "@/auth/auth-client";

export function GoogleButton() {
  return (
    <button
      type="button"
      onClick={() =>
        authClient.signIn.social({
          provider: "google",
          // A new user is sent on from here to the date-of-birth step.
          callbackURL: "/talks",
          errorCallbackURL: "/sign-in",
        })
      }
    >
      Continue with Google
    </button>
  );
}
