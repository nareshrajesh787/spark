"use client";

import { useActionState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { deleteMyAccount, type DeleteAccountState } from "./actions";

export function DeleteAccountForm() {
  const [state, action, pending] = useActionState<DeleteAccountState, FormData>(
    deleteMyAccount,
    {},
  );
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (state.confirmationError) input.current?.focus();
  }, [state]);

  return (
    <form action={action} className="flex flex-col items-start gap-4">
      <div className="w-full">
        <Field
          label="Type “delete” to confirm"
          // Errors are removed while sending, so repeats are announced again.
          error={
            !pending &&
            state.confirmationError && (
              <span role="alert">{state.confirmationError}</span>
            )
          }
        >
          <input
            ref={input}
            name="confirmation"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
        </Field>
      </div>
      {!pending && state.error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {state.error}
        </p>
      )}
      <Button type="submit" variant="danger" loading={pending}>
        Delete account
      </Button>
    </form>
  );
}
