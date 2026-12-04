import Link from "next/link";
import { Bloom } from "@/components/ui/Bloom";
import { buttonClasses } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";

/** The way in, with the mark inside it: its rays turn once on hover or focus. */
export function SignUpButton() {
  return (
    <Link
      href="/sign-up"
      className={cx(
        buttonClasses({ size: "lg" }),
        "bloom-cta pr-7 pl-4 hover:brightness-95 active:translate-y-px",
      )}
    >
      <Bloom weight="mark" tone="current" size={32} />
      Create a free account
    </Link>
  );
}
