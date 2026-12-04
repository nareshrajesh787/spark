// @vitest-environment node
import { issueSignedToken } from "@vercel/blob";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGNED_URL_MS, signedReadUrl } from "./storage";

vi.mock("@vercel/blob", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vercel/blob")>()),
  issueSignedToken: vi.fn(),
}));

const PATH = "users/a/takes/x.webm";

describe("signedReadUrl", () => {
  beforeEach(() => {
    vi.mocked(issueSignedToken).mockImplementation(async (options) => {
      const { pathname, operations, validUntil } = options!;
      const payload = {
        storeId: "teststore",
        pathname,
        operations,
        validUntil,
      };
      return {
        delegationToken: `${Buffer.from(JSON.stringify(payload)).toString("base64url")}.x`,
        clientSigningToken: "signing-key",
        validUntil: validUntil!,
      };
    });
  });
  afterEach(() => vi.useRealTimers());

  it("lets one private file be read for fifteen minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const url = new URL(await signedReadUrl(PATH));

    expect(SIGNED_URL_MS).toBe(15 * 60_000);
    expect(vi.mocked(issueSignedToken).mock.calls[0]![0]).toMatchObject({
      pathname: PATH,
      operations: ["get"],
      validUntil: Date.now() + SIGNED_URL_MS,
    });
    expect(url.protocol).toBe("https:");
    // What the acoustic service accepts.
    expect(url.hostname).toBe("teststore.private.blob.vercel-storage.com");
    expect(url.pathname).toBe(`/${PATH}`);
    expect(url.search).not.toBe("");
  });
});
