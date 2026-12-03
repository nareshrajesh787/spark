import { useEffect, useEffectEvent, useRef } from "react";
import { setBackEntry } from "@/components/shell/back-entry";

const MARK = "sparkRecorder";

/**
 * Catches browser Back (and swipe back) with a history entry of its own on the
 * same URL, there only while `armed`. Back then calls `onBack`, or, while
 * `held`, is undone and `onHeld` called instead.
 *
 * Returns `leave(then)`, for acting on Back's behalf: it uses up the entry
 * first.
 */
export function useBackGuard({
  armed,
  held,
  onHeld,
  onBack,
}: {
  armed: boolean;
  held: boolean;
  onHeld: () => void;
  onBack: () => void;
}) {
  /** Whether our entry is the current one. */
  const entry = useRef(false);
  /** Set while we are going back over it, with what to do afterwards. */
  const traversal = useRef<{ then?: () => void } | null>(null);

  function setEntry(present: boolean) {
    entry.current = present;
    setBackEntry(present);
  }

  function push() {
    window.history.pushState({ [MARK]: true }, "");
    setEntry(true);
  }

  function consume(then?: () => void) {
    traversal.current = { then };
    window.history.back();
  }

  /** Adds or drops the entry to match `armed`. */
  const sync = useEffectEvent(() => {
    // Going back is asynchronous; nothing is pushed until it has landed.
    if (traversal.current) return;
    if (armed && !entry.current) push();
    else if (!armed && entry.current) consume();
  });

  const popped = useEffectEvent((state: unknown) => {
    const ours = traversal.current;
    if (ours) {
      traversal.current = null;
      setEntry(false);
      // Armed again while it was under way, unless there's more to do.
      return ours.then ? ours.then() : sync();
    }
    // Not our entry that was left. It may be one that was arrived at.
    if (!entry.current) {
      return setEntry(Boolean((state as Record<string, unknown>)?.[MARK]));
    }
    setEntry(false);
    if (!held) return onBack();
    push();
    onHeld();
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

  useEffect(() => sync(), [armed]);

  return (then: () => void) => {
    if (traversal.current) {
      traversal.current.then ??= then;
    } else if (entry.current) consume(then);
    else then();
  };
}
