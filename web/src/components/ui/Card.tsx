import type { ComponentProps } from "react";
import { cx } from "./cx";

const TONES = {
  surface: "bg-surf text-ink",
  block: "bg-block text-onblock",
};

export type CardProps = ComponentProps<"div"> & {
  tone?: keyof typeof TONES;
};

export function Card({ tone = "surface", className, ...props }: CardProps) {
  return (
    <div
      {...props}
      data-surface={tone}
      className={cx("rounded-lg p-5", TONES[tone], className)}
    />
  );
}
