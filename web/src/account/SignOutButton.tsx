"use client";

import { useRouter } from "next/navigation";
import { useState, type ComponentProps } from "react";
import { authClient } from "@/auth/auth-client";
import { Button } from "@/components/ui/Button";

export function SignOutButton({
  blocked,
  ...button
}: {
  /** Why signing out has to wait. Said instead of signing out. */
  blocked?: string;
} & Pick<ComponentProps<typeof Button>, "variant" | "size" | "className">) {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const [refused, setRefused] = useState(false);
  if (refused && !blocked) setRefused(false);

  async function signOut() {
    if (blocked) return setRefused(true);
    setFailed(false);
    setPending(true);
    try {
      if ((await authClient.signOut()).error) throw new Error("Refused");
    } catch {
      setFailed(true);
      setPending(false);
      return;
    }
    router.push("/sign-in");
    // Drops anything the router cached while signed in.
    router.refresh();
  }

  return (
    <div className="flex flex-col items-start gap-3">
      {failed && (
        <p role="alert" className="text-sm font-semibold text-danger">
          We couldn’t sign you out. Try again.
        </p>
      )}
      {refused && (
        <p role="alert" className="text-sm font-semibold">
          {blocked}
        </p>
      )}
      <Button
        variant="secondary"
        {...button}
        loading={pending}
        onClick={signOut}
      >
        Sign out
      </Button>
    </div>
  );
}
