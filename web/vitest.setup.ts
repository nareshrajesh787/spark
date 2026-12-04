import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(cleanup);

// jsdom has no object URLs; tests that care about them spy on these.
URL.createObjectURL ??= () => "blob:test";
URL.revokeObjectURL ??= () => {};

// No test may reach a real provider, whatever the shell holds.
delete process.env.ASSEMBLYAI_API_KEY;
delete process.env.GEMINI_API_KEY;
