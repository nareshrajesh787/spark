"use client";

import { usePathname } from "next/navigation";
import { SignOutButton } from "@/account/SignOutButton";
import { buttonClasses } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { Wordmark } from "@/components/ui/Wordmark";
import { GuardedLink, useNavHeld } from "./nav-guard";

/** Entries without an `href` aren't built yet. */
const ENTRIES: { label: string; href?: string }[] = [
  { label: "Dashboard", href: "/dashboard" },
  { label: "Talks", href: "/talks" },
  { label: "Practice" },
  { label: "Progress", href: "/progress" },
  { label: "Settings", href: "/settings" },
];

const ROW =
  "flex min-h-control-sm items-center justify-between gap-2 rounded-md px-3 font-semibold";

/** The desktop navigation. Narrower screens don't show it. */
export function Sidebar() {
  const pathname = usePathname();
  const held = useNavHeld();

  return (
    <nav
      aria-label="Main"
      className="sticky top-0 flex h-dvh w-58 shrink-0 flex-col gap-6 overflow-y-auto bg-surf px-4 py-6 max-lg:hidden"
    >
      <div className="px-2">
        <Wordmark />
      </div>
      <ul className="flex flex-col gap-1.5">
        {ENTRIES.map(({ label, href }) => {
          const current =
            href && (pathname === href || pathname.startsWith(`${href}/`));
          return (
            <li key={label}>
              {href ? (
                <GuardedLink
                  href={href}
                  aria-current={current ? "page" : undefined}
                  className={cx(
                    ROW,
                    "ease-out",
                    current ? "bg-block text-onblock" : "hover:bg-bg",
                  )}
                >
                  {label}
                </GuardedLink>
              ) : (
                <span className={cx(ROW, "text-muted")}>
                  {label} <span className="text-xs font-medium">soon</span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-auto flex flex-col gap-3">
        <GuardedLink href="/talks/new" className={buttonClasses()}>
          New talk
        </GuardedLink>
        <SignOutButton
          variant="ghost"
          size="sm"
          className="self-stretch"
          blocked={
            held ? "Save or discard your work before signing out." : undefined
          }
        />
      </div>
    </nav>
  );
}

/** Off screen until it has keyboard focus. */
export function SkipLink({ target }: { target: string }) {
  return (
    <a
      href={`#${target}`}
      onClick={(event) => {
        // Following the fragment would add a history entry and fire
        // `popstate`, which the recording screen reads as browser Back.
        event.preventDefault();
        document.getElementById(target)?.focus();
      }}
      className="fixed top-3 left-3 z-50 inline-flex min-h-control-sm -translate-y-24 items-center rounded-md bg-block px-4 font-semibold text-onblock focus:translate-y-0 max-lg:hidden"
    >
      Skip to main content
    </a>
  );
}
