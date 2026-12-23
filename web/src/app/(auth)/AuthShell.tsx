import type { ReactNode } from "react";
import { Wordmark } from "@/components/ui/Wordmark";
import { Bloom } from "@/components/ui/Bloom";

/**
 * The frame of the signed-out screens: one column when narrow, split between a
 * brand panel and the form on a wide screen.
 */
export function AuthShell({
  title,
  wideTitle,
  children,
}: {
  title: string;
  /** The heading beside the brand panel, where `title` would repeat it. */
  wideTitle?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col lg:flex-row">
      <BrandPanel />
      <main className="mx-auto flex w-full max-w-sm flex-col gap-4 px-gutter pt-6 pb-10 lg:justify-center lg:py-12">
        <div className="lg:hidden">
          <Wordmark />
        </div>
        <h1 className="mb-1 text-2xl lg:mb-3 lg:text-3xl">
          {wideTitle ? (
            <>
              <span className="lg:hidden">{title}</span>
              <span className="max-lg:hidden">{wideTitle}</span>
            </>
          ) : (
            title
          )}
        </h1>
        {children}
      </main>
    </div>
  );
}

function BrandPanel() {
  return (
    <div
      data-surface="block"
      className="sticky top-0 flex h-dvh w-1/2 shrink-0 flex-col gap-8 overflow-hidden rounded-r-xl bg-block p-12 text-onblock max-lg:hidden"
    >
      <Wordmark />
      {/* The recording screen's voice bloom, held mid-word. */}
      <div className="mx-auto min-h-0 w-full max-w-lg flex-1">
        <Bloom level={0.4} />
      </div>
      <p className="font-display text-4xl font-extrabold whitespace-pre-line xl:text-5xl">
        {"Practice out loud.\nWalk in ready."}
      </p>
    </div>
  );
}

export const LINK_SPENT =
  "That link has expired or was already used. Ask for a new one.";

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

/**
 * A `ref` for the box around an answer that replaces a form, which would
 * otherwise take focus with it and may go unannounced.
 */
export const focusOnMount = (node: HTMLElement | null) => node?.focus();

export function AltLink({ children }: { children: ReactNode }) {
  return (
    <p className="text-center text-sm text-muted [&>a]:inline-flex [&>a]:min-h-control-sm [&>a]:items-center [&>a]:font-semibold [&>a]:text-ink [&>a]:underline [&>a]:underline-offset-4">
      {children}
    </p>
  );
}
