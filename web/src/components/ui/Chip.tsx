import type { ComponentProps, ReactNode } from "react";

/** A pill that stands for a visually hidden radio or checkbox. */
export function Chip({
  children,
  ...input
}: ComponentProps<"input"> & { children: ReactNode }) {
  return (
    <label className="relative inline-flex min-h-control-sm cursor-pointer items-center rounded-full border-2 border-control bg-surf px-4 py-1.5 text-sm font-semibold ease-out has-checked:border-ink has-checked:bg-ink has-checked:text-bg has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-focus">
      <input
        {...input}
        // Covers the pill, so it stays clickable and scrolls into view.
        className="absolute inset-0 cursor-pointer appearance-none rounded-full opacity-0"
      />
      {children}
    </label>
  );
}
