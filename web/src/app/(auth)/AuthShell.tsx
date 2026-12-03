import type { ReactNode } from "react";
import { Wordmark } from "@/components/ui/Wordmark";

/** The frame of the signed-out screens. */
export function AuthShell({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-4 px-gutter pt-6 pb-10">
      <Wordmark />
      <h1 className="mb-1 text-2xl">{title}</h1>
      {children}
    </main>
  );
}

export function Notice({
  tone = "status",
  children,
}: {
  tone?: "status" | "alert";
  children: ReactNode;
}) {
  return (
    <p
      role={tone}
      className={`rounded-lg bg-surf px-4 py-3 text-sm font-semibold ${tone === "alert" ? "text-danger" : ""}`}
    >
      {children}
    </p>
  );
}

export function AltLink({ children }: { children: ReactNode }) {
  return (
    <p className="text-center text-sm text-muted [&>a]:inline-flex [&>a]:min-h-control-sm [&>a]:items-center [&>a]:font-semibold [&>a]:text-ink [&>a]:underline [&>a]:underline-offset-4">
      {children}
    </p>
  );
}
