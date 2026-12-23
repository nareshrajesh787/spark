"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** A page's heading, focused as it opens unless the address names a field. */
export function PageHeading({ children }: { children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!window.location.hash) heading.current?.focus();
  }, []);
  return (
    <h1 ref={heading} tabIndex={-1} className="mb-4 rounded-sm text-3xl">
      {children}
    </h1>
  );
}
