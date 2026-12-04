import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.test.{ts,tsx}", "eval/**/*.test.ts"],
    // So that mocks of `next/headers` reach the cookies Better Auth writes.
    server: { deps: { inline: [/better-auth/] } },
    // Each database test migrates a fresh PGlite, which on a busy machine can
    // take far longer than the defaults allow.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
