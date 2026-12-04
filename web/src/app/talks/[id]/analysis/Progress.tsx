import { cx } from "@/components/ui/cx";
import { CheckIcon } from "@/components/ui/icons";
import type { Step } from "./format";

const SAID = { done: "done", current: "in progress", waiting: "to come" };

/** The steps of a run under way. */
export function Progress({ steps }: { steps: Step[] }) {
  return (
    <div
      data-surface="block"
      className="flex flex-col gap-4 rounded-xl bg-block px-6 py-6 text-onblock sm:px-8"
    >
      <p className="font-display text-2xl font-extrabold">
        Spark is going through your take
      </p>
      <ol aria-label="Progress" className="flex flex-col gap-3">
        {steps.map(({ label, state }) => (
          <li
            key={label}
            aria-current={state === "current" ? "step" : undefined}
            className={cx(
              "flex items-center gap-3",
              state === "current" && "text-lg font-bold",
              state === "waiting" && "opacity-70",
            )}
          >
            <span
              aria-hidden="true"
              className={cx(
                "grid size-6 shrink-0 place-items-center rounded-full",
                state === "done" && "bg-coral text-oncoral",
                state === "current" &&
                  "animate-spin border-4 border-coral border-r-transparent motion-reduce:animate-none",
                state === "waiting" && "border-2 border-current",
              )}
            >
              {state === "done" && <CheckIcon />}
            </span>
            {label}
            <span className="sr-only">, {SAID[state]}</span>
          </li>
        ))}
      </ol>
      <p className="text-sm">
        Results appear here as each step finishes. It carries on if you leave.
      </p>
    </div>
  );
}
