// @vitest-environment node
import { Pool } from "@neondatabase/serverless";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("getDb", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("needs DATABASE_URL only when called, not when imported", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const { getDb } = await import("./client");

    expect(() => getDb()).toThrow("DATABASE_URL is not set");
  });

  it("reads DATABASE_URL at call time and reuses the client", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const { getDb } = await import("./client");
    vi.stubEnv("DATABASE_URL", "postgresql://u:p@db.example.test/spark");

    expect(getDb()).toBe(getDb());
  });

  it("uses the Pool driver, which supports interactive transactions", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://u:p@db.example.test/spark");
    const { getDb } = await import("./client");

    expect((getDb() as unknown as { $client: unknown }).$client).toBeInstanceOf(
      Pool,
    );
  });
});
