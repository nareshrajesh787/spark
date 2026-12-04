import { cx } from "./cx";
import { ChevronIcon } from "./icons";

/**
 * The row that opens and closes a `<details>`, which must have the `group`
 * class: the arrow points down while closed and up while open.
 */
export function Summary({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <summary
      className={cx(
        "flex min-h-control-md cursor-pointer list-none items-center justify-between gap-3 rounded-md [&::-webkit-details-marker]:hidden",
        className,
      )}
    >
      {children}
      <span className="group-open:rotate-180 motion-safe:transition-transform">
        <ChevronIcon />
      </span>
    </summary>
  );
}
