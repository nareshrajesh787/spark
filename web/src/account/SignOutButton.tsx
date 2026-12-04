"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/auth/auth-client";
import { Button } from "@/components/ui/Button";

export function SignOutButton() {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);

  async function signOut() {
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
      <Button variant="secondary" loading={pending} onClick={signOut}>
        Sign out
      </Button>
    </div>
  );
}
