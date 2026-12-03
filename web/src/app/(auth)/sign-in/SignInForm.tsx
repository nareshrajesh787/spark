"use client";

import { authClient } from "@/auth/auth-client";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { fieldAlert } from "../field-alert";
import { useAuthForm } from "../use-auth-form";

export function SignInForm() {
  const { form, fieldError, formError, pending, onSubmit } = useAuthForm(
    (field) =>
      authClient.signIn.email({
        email: field("email"),
        password: field("password"),
      }),
    // A wrong pair is most often fixed by retyping the password.
    (message) => (/password/i.test(message) ? "password" : null),
  );

  return (
    // `post` keeps the password out of the URL if submitted before hydration.
    <form
      ref={form}
      method="post"
      aria-label="Sign in"
      onSubmit={onSubmit}
      className="flex flex-col gap-3"
    >
      <Field label="Email" error={fieldAlert(fieldError("email"))}>
        <input
          type="email"
          name="email"
          autoComplete="email"
          placeholder="priya@example.com"
          required
        />
      </Field>
      <Field label="Password" error={fieldAlert(fieldError("password"))}>
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          required
        />
      </Field>
      {formError && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {formError}
        </p>
      )}
      <Button type="submit" size="lg" loading={pending} className="mt-2">
        Sign in
      </Button>
    </form>
  );
}
