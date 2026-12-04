import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(cleanup);

// jsdom has no object URLs; tests that care about them spy on these.
URL.createObjectURL ??= () => "blob:test";
URL.revokeObjectURL ??= () => {};
