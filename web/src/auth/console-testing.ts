// Captures everything written to the console. Tests only.
import { inspect } from "node:util";
import { vi } from "vitest";

export function captureConsole() {
  const written: string[] = [];
  for (const level of ["error", "warn", "log", "info", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      written.push(
        args.map((arg) => inspect(arg, { depth: Infinity })).join(" "),
      );
    });
  }
  return () => written.join("\n");
}
