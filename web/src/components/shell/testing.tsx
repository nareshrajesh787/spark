import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import type { ReactNode } from "react";
import { vi } from "vitest";

/**
 * Stands in for the router in tests of links. Under Vitest `next/link` is the
 * Pages Router's, which takes its router from this context.
 */
export const testRouter = {
  push: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(async () => {}),
  asPath: "/",
  pathname: "/",
  isLocaleDomain: false,
};

export const WithRouter = ({ children }: { children: ReactNode }) => (
  <RouterContext value={testRouter as never}>{children}</RouterContext>
);

/**
 * Gives jsdom a window width: `matchMedia` answers every query with it. Returns
 * a way to resize. Undo with `vi.unstubAllGlobals()`.
 */
export function installViewport(wide: boolean) {
  let matches = wide;
  const listeners = new Set<() => void>();
  vi.stubGlobal("matchMedia", (media: string) => ({
    media,
    get matches() {
      return matches;
    },
    addEventListener: (_: string, listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) =>
      listeners.delete(listener),
  }));
  return (next: boolean) => {
    matches = next;
    listeners.forEach((listener) => listener());
  };
}
