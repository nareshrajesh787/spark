import Link from "next/link";
import { buttonClasses } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";

/** The way in. */
export function SignUpButton() {
  return (
    <Link
      href="/sign-up"
      className={cx(
        buttonClasses({ size: "lg" }),
        "px-7 hover:brightness-95 active:translate-y-px",
      )}
    >
      Create a free account
    </Link>
  );
}
