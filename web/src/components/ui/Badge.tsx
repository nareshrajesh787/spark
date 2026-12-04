import type { ComponentProps } from "react";
import { cx } from "./cx";

const TONES = {
  outline: "border-current",
  accent: "border-transparent bg-coral text-oncoral",
  block: "border-transparent bg-block text-onblock",
};

export type BadgeProps = ComponentProps<"span"> & {
  tone?: keyof typeof TONES;
};

export function Badge({ tone = "outline", className, ...props }: BadgeProps) {
  return (
    <span
      {...props}
      className={cx(
        "inline-flex items-center rounded-full border-[1.5px] px-3 py-1 text-xs font-semibold",
        TONES[tone],
        className,
      )}
    />
  );
}
