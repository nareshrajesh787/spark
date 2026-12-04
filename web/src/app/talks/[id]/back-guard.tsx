"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type RefObject,
} from "react";
import { setBackEntry } from "@/components/shell/back-entry";

const MARK = "sparkBackGuard";

/** What one part of the page wants of browser Back. */
export type BackClaim = {
  /** Back is to come here first. */
  armed: boolean;
  /** There is something to lose: Back is undone and `onHeld` called. */
  held: boolean;
  /** Ask the person. If they agree to lose it, call `proceed`. */
  onHeld: () => void;
  /** Back, when armed with nothing to lose. */
  onBack?: () => void;
  /** Gives up what is held, once Back is really going. */
  discard?: () => void;
  /** Any change to this, even back again, ends an agreement to lose it. */
  work?: unknown;
};

type Claim = RefObject<BackClaim>;

type Guard = {
  /** Adds a claim, or takes note that it has changed. */
  update: (key: string, claim: Claim) => void;
  remove: (key: string) => void;
  /** Forgets any agreement to lose what the claim held. */
  retract: (key: string) => void;
  leave: (key: string, then: () => void) => void;
  proceed: (key: string) => void;
  agreedElsewhere: (key: string) => boolean;
};

const GuardContext = createContext<Guard | null>(null);

/**
 * Catches browser Back (and swipe back) for everything on the page that claims
 * it, with one history entry of its own on the same URL, there only while some
 * claim is armed.
 */
export function BackGuardProvider({ children }: { children: React.ReactNode }) {
  /** The one that took hold last is at the end. */
  const claims = useRef(new Map<string, Claim>());
  const holding = useRef(new Set<string>());
  /** Counts the times the entry may have stopped matching the claims. */
  const [changes, setChanges] = useState(0);
  /** Whether our entry is the current one. */
  const entry = useRef(false);
  /** Set while we are going back over it, with what to do afterwards. */
  const traversal = useRef<{ then: () => void; away: boolean } | null>(null);
  /** The claims whose present work the person has agreed to lose. */
  const agreed = useRef(new Set<string>());

  const armed = (except?: string) =>
    [...claims.current].some(
      ([key, claim]) => key !== except && claim.current.armed,
    );
  /** Newest first. */
  const held = () =>
    [...claims.current].filter(([, claim]) => claim.current.held).reverse();

  function setEntry(present: boolean) {
    entry.current = present;
    setBackEntry(present);
  }

  function push() {
    window.history.pushState({ [MARK]: true }, "");
    setEntry(true);
  }

  function consume(then: () => void, away: boolean) {
    traversal.current = { then, away };
    window.history.back();
  }

  /** Adds or drops the entry to match the claims. */
  const sync = useEffectEvent(() => {
    // Going back is asynchronous; nothing is pushed until it has landed.
    if (traversal.current) return;
    if (armed() && !entry.current) push();
    else if (!armed() && entry.current) consume(() => {}, false);
  });

  const popped = useEffectEvent((state: unknown) => {
    const ours = traversal.current;
    if (ours) {
      traversal.current = null;
      setEntry(false);
      ours.then();
      // Something may have armed while it was under way.
      if (!ours.away) setChanges((count) => count + 1);
      return;
    }
    // Not our entry that was left. It may be one that was arrived at.
    if (!entry.current) {
      return setEntry(Boolean((state as Record<string, unknown>)?.[MARK]));
    }
    setEntry(false);
    agreed.current.clear();
    // A screen opened over the page closes first, as that loses nothing.
    const open = [...claims.current].find(
      ([, { current }]) => current.armed && !current.held,
    );
    if (open) {
      // Still there for whatever else wants it.
      if (armed(open[0])) push();
      return open[1].current.onBack?.();
    }
    const [first] = held();
    // Released only just now: let Back carry on.
    if (!first) return window.history.back();
    push();
    first[1].current.onHeld();
  });

  useEffect(() => {
    // Already there after a reload, or when React runs effects twice.
    setEntry(Boolean(window.history.state?.[MARK]));
    const listener = (event: PopStateEvent) => popped(event.state);
    window.addEventListener("popstate", listener);
    return () => {
      window.removeEventListener("popstate", listener);
      setBackEntry(false);
    };
  }, []);

  // After the claims' own effects, so they are up to date.
  useEffect(() => sync(), [changes]);

  const update = useCallback((key: string, claim: Claim) => {
    const holds = claim.current.held;
    // To the end of the line on taking hold.
    if (holds && !holding.current.has(key)) claims.current.delete(key);
    if (holds) holding.current.add(key);
    else holding.current.delete(key);
    claims.current.set(key, claim);
    setChanges((count) => count + 1);
  }, []);
  const retract = useCallback((key: string) => {
    agreed.current.delete(key);
  }, []);
  const remove = useCallback((key: string) => {
    claims.current.delete(key);
    holding.current.delete(key);
    setChanges((count) => count + 1);
  }, []);

  const leave = (key: string, then: () => void) => {
    // Unmounted since, so too late: the person may be on another page.
    if (!claims.current.has(key)) return;
    // The entry stays for whoever else wants it.
    if (armed(key)) then();
    else if (traversal.current) traversal.current.then = then;
    else if (entry.current) consume(then, false);
    else then();
  };

  const proceed = (key: string) => {
    const claim = claims.current.get(key);
    if (!claim) return;
    agreed.current.add(key);
    const next = held().find(([other]) => !agreed.current.has(other));
    if (next) return next[1].current.onHeld();
    const given = held();
    const back = () => window.history.back();
    // Once for our entry, then for the page.
    if (entry.current) consume(back, true);
    else back();
    given.forEach(([, { current }]) => current.discard?.());
  };

  const agreedElsewhere = (key: string) =>
    held().some(([other]) => other !== key && agreed.current.has(other));

  return (
    <GuardContext
      value={{ update, remove, retract, leave, proceed, agreedElsewhere }}
    >
      {children}
    </GuardContext>
  );
}

/**
 * Claims browser Back for part of the page, within a `BackGuardProvider`.
 *
 * `leave(then)` is for acting on Back's behalf without leaving the page: it uses
 * up the history entry first, unless another claim still wants it.
 *
 * Neither does anything once the claimant has unmounted. `agreedElsewhere()`
 * says whether the person has already agreed to lose something else held.
 *
 * `proceed()` says the person agreed, when asked by `onHeld`, to lose what is
 * held. Anything else held is asked about next; once all is agreed, everything
 * is discarded and Back goes ahead.
 */
export function useBackGuard(claim: BackClaim) {
  const guard = useContext(GuardContext);
  // A guard that silently guards nothing would lose someone's work.
  if (!guard) throw new Error("useBackGuard needs a BackGuardProvider");
  const { update, remove, retract } = guard;
  const key = useId();
  const latest = useRef(claim);

  useEffect(() => {
    latest.current = claim;
  });
  useEffect(() => () => remove(key), [key, remove]);
  // Not compared later: a save that fails can put the same work back.
  useEffect(() => retract(key), [claim.work, key, retract]);
  useEffect(() => update(key, latest), [claim.armed, claim.held, key, update]);

  return {
    leave: (then: () => void) => guard.leave(key, then),
    proceed: () => guard.proceed(key),
    agreedElsewhere: () => guard.agreedElsewhere(key),
  };
}
