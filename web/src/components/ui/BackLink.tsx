import { GuardedLink } from "@/components/shell/nav-guard";
import { BackIcon } from "./icons";

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <GuardedLink
      href={href}
      className="inline-flex min-h-control-sm items-center gap-1 self-start rounded-md pr-2 text-sm font-semibold"
    >
      <BackIcon />
      {label}
    </GuardedLink>
  );
}
