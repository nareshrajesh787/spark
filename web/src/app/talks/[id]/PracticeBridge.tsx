import { GuardedLink } from "@/components/shell/nav-guard";
import { buttonClasses } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import type { Bridge } from "@/practice/bridge";

/** One tap into the drill for what a talk showed. */
export function PracticeBridge({ drillId, line }: Bridge) {
  return (
    <GuardedLink
      href={`/practice?drill=${drillId}`}
      className={cx(
        buttonClasses({ variant: "secondary" }),
        "h-auto self-start py-2 text-left whitespace-normal",
      )}
    >
      Your talk showed {line}: practise that
    </GuardedLink>
  );
}
