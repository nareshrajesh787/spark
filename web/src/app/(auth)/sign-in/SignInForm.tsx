"use client";

import { authClient } from "@/auth/auth-client";
import { useAuthForm } from "../use-auth-form";

export function SignInForm() {
  const { error, pending, onSubmit } = useAuthForm((field) =>
    authClient.signIn.email({
      email: field("email"),
      password: field("password"),
    }),
  );

  return (
    // `post` keeps the password out of the URL if submitted before hydration.
    <form method="post" aria-label="Sign in" onSubmit={onSubmit}>
      <label>
        Email
        <input type="email" name="email" autoComplete="email" required />
      </label>
      <label>
        Password
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          required
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={pending}>
        Sign in
      </button>
    </form>
  );
}
