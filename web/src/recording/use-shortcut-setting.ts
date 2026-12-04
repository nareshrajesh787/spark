import { useSyncExternalStore } from "react";

const KEY = "spark.shortcut.r";
const listeners = new Set<() => void>();
/** The choice made on this page, when storage wouldn't take it. */
let unsaved: boolean | null = null;

function read() {
  if (unsaved !== null) return unsaved;
  try {
    return window.localStorage.getItem(KEY) !== "off";
  } catch {
    // Reading `localStorage` itself throws where the browser blocks it.
    return true;
  }
}

function write(on: boolean) {
  try {
    window.localStorage.setItem(KEY, on ? "on" : "off");
    unsaved = null;
  } catch {
    unsaved = on;
  }
  listeners.forEach((changed) => changed());
}

function subscribe(changed: () => void) {
  listeners.add(changed);
  // Changed in another tab.
  window.addEventListener("storage", changed);
  return () => {
    listeners.delete(changed);
    window.removeEventListener("storage", changed);
  };
}

/**
 * Whether the `R` shortcut is wanted, remembered in this browser; on unless
 * turned off. Always on for the server and while hydrating, which can't know.
 */
export function useShortcutSetting(): [boolean, (on: boolean) => void] {
  return [useSyncExternalStore(subscribe, read, () => true), write];
}
