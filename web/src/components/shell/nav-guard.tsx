"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { Button } from "@/components/ui/Button";
import { hasBackEntry } from "./back-entry";

type Hold = { key: string; question: string };

/** How most questions begin. Asked together, they say it once. */
const LEAD = "Leave without saving? ";

type Destination = {
  /** The link that was clicked, to give focus back to. */
  link: HTMLAnchorElement;
  href: string;
  replace: boolean;
  scroll: boolean;
};

type Guard = {
  /** Whether anything is held. */
  held: boolean;
  /** Adds a holder, or rewords its question without changing its place. */
  hold: (key: string, question: string) => void;
  release: (key: string) => void;
  /**
   * Stops the navigation if anything is held: to ask first, or for good if it
   * is to the page already open. Says whether it stopped it.
   */
  intercept: (to: Destination) => boolean;
};

const GuardContext = createContext<Guard | null>(null);

/**
 * Lets screens with something to lose stop the app's own links. Browser Back
 * and closing the tab are not its business.
 */
export function NavGuardProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  /** Oldest first. */
  const [holds, setHolds] = useState<Hold[]>([]);
  const [destination, setDestination] = useState<Destination | null>(null);
  const held = holds.length > 0;
  // Nothing left to lose, so nothing left to ask.
  if (destination && !held) setDestination(null);

  const hold = useCallback((key: string, question: string) => {
    setHolds((holds) =>
      holds.some((held) => held.key === key)
        ? holds.map((held) => (held.key === key ? { key, question } : held))
        : [...holds, { key, question }],
    );
  }, []);
  const release = useCallback((key: string) => {
    setHolds((holds) => holds.filter((held) => held.key !== key));
  }, []);
  const intercept = (to: Destination) => {
    if (!held) return false;
    // Following it would fetch the page again, which reloads it when offline,
    // after a deploy and the like, or leaves it if the session has gone.
    if (isOpenPage(to.href)) focusPage();
    else setDestination(to);
    return true;
  };

  return (
    <GuardContext value={{ held, hold, release, intercept }}>
      {children}
      {destination && held && (
        <LeaveQuestion
          holds={holds}
          to={destination}
          onLeave={() => {
            setDestination(null);
            // A spare entry would leave Back needing an extra press.
            const replace = destination.replace || hasBackEntry();
            router[replace ? "replace" : "push"](destination.href, {
              scroll: destination.scroll,
            });
          }}
          onStay={() => {
            setDestination(null);
            destination.link.focus();
          }}
        />
      )}
    </GuardContext>
  );
}

/** Whether an address differs from the one open by no more than a fragment. */
function isOpenPage(href: string) {
  const to = new URL(href, window.location.href);
  const { origin, pathname, search } = window.location;
  return (
    to.origin === origin && to.pathname === pathname && to.search === search
  );
}

function giveBackFocus(link: HTMLAnchorElement) {
  link.focus();
  // The link has gone or is hidden, so the page itself.
  if (document.activeElement !== link) focusPage();
}

function focusPage() {
  const main = document.querySelector("main");
  if (main) main.tabIndex = -1;
  main?.focus();
}

/**
 * Not modal: the page stays usable, so the person can save what they would
 * otherwise lose.
 */
function LeaveQuestion({
  holds,
  to,
  onLeave,
  onStay,
}: {
  holds: Hold[];
  to: Destination;
  onLeave: () => void;
  onStay: () => void;
}) {
  const id = useId();
  const stay = useRef<HTMLButtonElement>(null);

  // Again for each link clicked while the question is up.
  useEffect(() => stay.current?.focus(), [to]);

  /** If the question closes while focused, focus goes back to the link. */
  const dialog = useCallback(
    (element: HTMLDivElement) => () => {
      if (element.contains(document.activeElement)) giveBackFocus(to.link);
    },
    [to],
  );

  return (
    // Where it can't cover anything that would save the work: over the sidebar
    // on a wide screen, and clear of the buttons at the foot of a narrow one.
    <div className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center p-4 lg:top-auto lg:right-auto lg:bottom-0 lg:w-58 lg:p-2">
      <div
        ref={dialog}
        role="alertdialog"
        data-confirmation
        // Leaving loses everything held, so every question names it.
        aria-labelledby={holds.map(({ key }) => id + key).join(" ")}
        onKeyDown={(event) => {
          if (event.key === "Escape") onStay();
        }}
        className="pointer-events-auto flex w-full max-w-md flex-col items-center gap-3 rounded-lg border-2 border-control bg-surf p-5 text-center text-ink"
      >
        {holds.map(({ key, question }, index) => (
          <p key={key} id={id + key} className="font-semibold">
            {question.startsWith(LEAD) &&
            holds.slice(0, index).some((h) => h.question.startsWith(LEAD))
              ? question.slice(LEAD.length)
              : question}
          </p>
        ))}
        <div className="flex flex-wrap justify-center gap-3">
          <Button variant="danger" size="sm" onClick={onLeave}>
            Leave
          </Button>
          <Button ref={stay} variant="ghost" size="sm" onClick={onStay}>
            Stay here
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * While `held`, the app's guarded links ask `question` before leaving. With
 * several holders, all their questions are asked together, in the order they
 * took hold.
 */
export function useNavGuard(held: boolean, question: string): void {
  const guard = useContext(GuardContext);
  // A guard that silently guards nothing would lose someone's work.
  if (!guard) throw new Error("useNavGuard needs a NavGuardProvider");
  const { hold, release } = guard;
  const key = useId();

  useEffect(() => {
    if (!held) return;
    return () => release(key);
  }, [held, key, release]);

  useEffect(() => {
    if (held) hold(key, question);
  }, [held, question, key, hold]);
}

/** Whether anything would be lost by leaving. */
export function useNavHeld(): boolean {
  return useContext(GuardContext)?.held ?? false;
}

/**
 * A `Link` that asks first while anything is held, and then goes nowhere if it
 * points at the page already open. Clicks that open a new tab go through, as
 * Next.js doesn't count them as navigation. Outside a provider it is an
 * ordinary link.
 */
export function GuardedLink({
  onClick,
  onNavigate,
  ...props
}: ComponentProps<typeof Link>) {
  const guard = useContext(GuardContext);
  const clicked = useRef<HTMLAnchorElement>(null);

  return (
    <Link
      {...props}
      onClick={(event) => {
        clicked.current = event.currentTarget;
        onClick?.(event);
      }}
      onNavigate={(event) => {
        let cancelled = false;
        onNavigate?.({
          preventDefault: () => {
            cancelled = true;
            event.preventDefault();
          },
        });
        const link = clicked.current;
        if (cancelled || !link) return;
        const asked = guard?.intercept({
          link,
          // As rendered, so an object `href` arrives already formatted.
          href: link.getAttribute("href")!,
          replace: props.replace ?? false,
          scroll: props.scroll ?? true,
        });
        if (asked) event.preventDefault();
      }}
    />
  );
}
