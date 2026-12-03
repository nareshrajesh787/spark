"use client";

import { authClient } from "@/auth/auth-client";
import { useAuthForm } from "../use-auth-form";

export function SignUpForm() {
  const { error, pending, onSubmit } = useAuthForm((field) =>
    authClient.signUp.email({
      name: field("name"),
      email: field("email"),
      password: field("password"),
      birthDate: field("birthDate"),
    }),
  );

  return (
    // `post` keeps the password out of the URL if submitted before hydration.
    <form method="post" aria-label="Sign up" onSubmit={onSubmit}>
      <label>
        Name
        <input name="name" autoComplete="name" required />
      </label>
      <label>
        Email
        <input type="email" name="email" autoComplete="email" required />
      </label>
      <label>
        Password
        <input
          type="password"
          name="password"
          autoComplete="new-password"
          minLength={8}
          required
        />
      </label>
      <label>
        Date of birth
        <input type="date" name="birthDate" autoComplete="bday" required />
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={pending}>
        Sign up
      </button>
    </form>
  );
}
