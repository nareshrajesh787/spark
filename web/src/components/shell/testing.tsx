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
