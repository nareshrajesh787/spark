"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};

/**
 * Today in the viewer's calendar. Null on the server and while hydrating, which
 * don't know the viewer's time zone.
 */
export function useToday(): Date | null {
  const day = useSyncExternalStore(
    never,
    () => new Date().toDateString(),
    () => null,
  );
  return day ? new Date(day) : null;
}
