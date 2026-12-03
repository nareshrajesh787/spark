// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { start } from "workflow/api";
import { pingWorkflow } from "@/workflows/ping";
import { POST } from "./route";

vi.mock("workflow/api", () => ({ start: vi.fn() }));

const request = (authorization?: string) =>
  new Request("https://preview.example.test/api/ping-workflow", {
    method: "POST",
    headers: authorization ? { authorization } : {},
  });

beforeEach(() => {
  vi.mocked(start).mockReset();
  vi.mocked(start).mockResolvedValue({ runId: "wrun_1" } as never);
  vi.stubEnv("CRON_SECRET", "test-cron-secret");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/ping-workflow", () => {
  it.each([undefined, "Bearer wrong"])(
    "refuses a caller sending %s",
    async (authorization) => {
      expect((await POST(request(authorization))).status).toBe(401);
      expect(start).not.toHaveBeenCalled();
    },
  );

  it("refuses everyone while CRON_SECRET is unset", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await POST(request("Bearer "))).status).toBe(401);
    expect(start).not.toHaveBeenCalled();
  });

  it("starts the workflow for this origin and returns the run id", async () => {
    const response = await POST(request("Bearer test-cron-secret"));
    expect(await response.json()).toEqual({ runId: "wrun_1" });
    expect(start).toHaveBeenCalledWith(pingWorkflow, [
      "https://preview.example.test",
    ]);
  });
});
