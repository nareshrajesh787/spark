import type { ComponentProps } from "react";
import { cx } from "./cx";

const VARIANTS = {
  primary: "border-transparent bg-coral font-bold text-oncoral",
  // A block-coloured button would disappear on a colour block, so it inverts.
  secondary:
    "border-transparent bg-block text-onblock in-data-[surface=block]:bg-surf in-data-[surface=block]:text-ink",
  ghost: "border-current bg-transparent font-semibold",
  danger: "border-transparent bg-danger text-ondanger",
};

const SIZES = {
  sm: "min-h-control-sm rounded-md px-4 text-sm",
  md: "min-h-control-md rounded-lg px-5 text-base",
  lg: "min-h-control-lg rounded-lg px-6 text-lg",
};

export type ButtonProps = ComponentProps<"button"> & {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  /** Shows a spinner and disables the button; the label stays readable. */
  loading?: boolean;
};

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-variant={variant}
      data-size={size}
      className={cx(
        "inline-flex items-center justify-center gap-2.5 border-2 py-2 font-semibold ease-out",
        "cursor-pointer transition-[filter,translate] enabled:hover:brightness-95 enabled:active:translate-y-px",
        loading
          ? "disabled:cursor-wait"
          : "disabled:cursor-not-allowed disabled:opacity-55",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
    >
      {loading && (
        <span
          data-spinner
          aria-hidden="true"
          className="size-4 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent"
        />
      )}
      {children}
    </button>
  );
}
