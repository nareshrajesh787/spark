import { useSyncExternalStore } from "react";

/** Tailwind's `lg`, where the desktop layout starts. */
const DESKTOP = "(min-width: 64rem)";

function subscribe(changed: () => void) {
  // Missing under jsdom.
  const query = window.matchMedia?.(DESKTOP);
  query?.addEventListener("change", changed);
  return () => query?.removeEventListener("change", changed);
}

/**
 * Whether the window is wide enough for the desktop layout. False on the server
 * and while hydrating, so anything only CSS could decide is better left to CSS.
 */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(DESKTOP).matches ?? false,
    () => false,
  );
}
