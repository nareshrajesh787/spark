import type { ComponentProps } from "react";
import { cx } from "./cx";

const VARIANTS = {
  primary: "border-transparent bg-coral font-bold text-oncoral",
  // The surface decides these, so the button stays visible on colour blocks.
  secondary: "border-transparent bg-secondary font-semibold text-onsecondary",
  ghost:
    "border-current bg-transparent font-semibold enabled:hover:bg-current/15",
  danger: "border-transparent bg-danger font-semibold text-ondanger",
};

const SIZES = {
  sm: "min-h-control-sm rounded-md px-4 text-sm",
  md: "min-h-control-md rounded-lg px-5 text-base",
  lg: "min-h-control-lg rounded-lg px-6 text-lg",
};

type Look = {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
};

/** The look of a button, for links that should read as one. */
export function buttonClasses({ variant = "primary", size = "md" }: Look = {}) {
  return cx(
    "inline-flex items-center justify-center gap-2.5 border-2 py-2 text-center ease-out",
    "cursor-pointer transition-[filter,translate,background-color]",
    VARIANTS[variant],
    SIZES[size],
  );
}

export type ButtonProps = ComponentProps<"button"> & {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  /**
   * Shows a spinner and ignores presses; the label stays readable. Not
   * `disabled`, which would drop keyboard focus.
   */
  loading?: boolean;
};

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  className,
  children,
  onClick,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      // Stops a form being sent too, by click or by Enter.
      onClick={loading ? (event) => event.preventDefault() : onClick}
      disabled={disabled}
      aria-disabled={loading || props["aria-disabled"]}
      aria-busy={loading || props["aria-busy"]}
      data-variant={variant}
      data-size={size}
      className={cx(
        buttonClasses({ variant, size }),
        "enabled:hover:brightness-95 enabled:active:translate-y-px",
        loading
          ? "cursor-wait"
          : "disabled:cursor-not-allowed disabled:opacity-55 aria-disabled:cursor-not-allowed aria-disabled:opacity-55",
        className,
      )}
    >
      {loading && (
        <span
          data-spinner
          aria-hidden="true"
          className="size-4 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none motion-reduce:border-dotted motion-reduce:border-r-current"
        />
      )}
      {children}
    </button>
  );
}
