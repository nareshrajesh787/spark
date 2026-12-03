import { useEffect, useEffectEvent, useRef } from "react";

const MARK = "sparkRecorder";

/**
 * Makes browser Back (and swipe back) close the screen using this, rather than
 * leave the page: the screen gets a history entry of its own on the same URL.
 * While `held`, Back is undone and `onHeld` called instead.
 *
 * Returns `leave(then)`, for closing the screen by any other means: it uses up
 * the entry first.
 */
export function useBackGuard({
  held,
  onHeld,
  onBack,
}: {
  held: boolean;
  onHeld: () => void;
  onBack: () => void;
}) {
  /** What to do once the entry is used up. */
  const leaving = useRef<(() => void) | null>(null);

  const push = () => window.history.pushState({ [MARK]: true }, "");

  const popped = useEffectEvent(() => {
    const then = leaving.current;
    leaving.current = null;
    if (then) return then();
    if (!held) return onBack();
    push();
    onHeld();
  });

  useEffect(() => {
    // Already there after a reload, or when React runs effects twice.
    if (!window.history.state?.[MARK]) push();
    const listener = () => popped();
    window.addEventListener("popstate", listener);
    return () => window.removeEventListener("popstate", listener);
  }, []);

  return (then: () => void) => {
    if (leaving.current) return;
    leaving.current = then;
    window.history.back();
  };
}
