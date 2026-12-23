"use client";

import { INVALID_BIRTH_DATE_MESSAGE, UNDERAGE_MESSAGE } from "@/auth/age";
import { authClient } from "@/auth/auth-client";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { useAuthForm } from "../use-auth-form";

/** Which input the server's refusal is about. */
function locate(message: string) {
  if (message === UNDERAGE_MESSAGE || message === INVALID_BIRTH_DATE_MESSAGE) {
    return "birthDate";
  }
  if (/email/i.test(message)) return "email";
  if (/password/i.test(message)) return "password";
  if (/^name\b/i.test(message)) return "name";
  return null;
}

export function SignUpForm() {
  const { form, fieldError, formError, pending, onSubmit } = useAuthForm(
    (field) =>
      authClient.signUp.email({
        name: field("name"),
        email: field("email"),
        password: field("password"),
        birthDate: field("birthDate"),
      }),
    locate,
    // A new account is heard first.
    "/welcome",
  );

  return (
    // `post` keeps the password out of the URL if submitted before hydration.
    <form
      ref={form}
      method="post"
      aria-label="Sign up"
      onSubmit={onSubmit}
      className="flex flex-col gap-3"
    >
      <Field label="Name" error={fieldError("name")}>
        <input
          name="name"
          autoComplete="name"
          placeholder="Priya Shah"
          required
        />
      </Field>
      <Field label="Email" error={fieldError("email")}>
        <input
          type="email"
          name="email"
          autoComplete="email"
          placeholder="priya@example.com"
          required
        />
      </Field>
      <Field label="Password" error={fieldError("password")}>
        <input
          type="password"
          name="password"
          autoComplete="new-password"
          placeholder="At least 8 characters"
          minLength={8}
          required
        />
      </Field>
      <Field label="Date of birth" error={fieldError("birthDate")}>
        <input type="date" name="birthDate" autoComplete="bday" required />
      </Field>
      {formError && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {formError}
        </p>
      )}
      <Button type="submit" size="lg" loading={pending} className="mt-2">
        Create account
      </Button>
    </form>
  );
}
