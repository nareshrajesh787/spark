// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { mailConfig, resendMailer } from "./send";

const config = { apiKey: "re_test", from: "Spark <mail@example.test>" };
const mail = { to: "sam@example.test", subject: "Hello", text: "A link" };

describe("mail", () => {
  it.each([
    [{}],
    [{ RESEND_API_KEY: "re_test" }],
    [{ MAIL_FROM: "a@example.test" }],
    [{ RESEND_API_KEY: "", MAIL_FROM: "a@example.test" }],
  ])("is off for %j", (env) => {
    expect(mailConfig(env)).toBeUndefined();
  });

  it("is on with both", () => {
    expect(
      mailConfig({ RESEND_API_KEY: "re_test", MAIL_FROM: config.from }),
    ).toEqual(config);
  });

  it("sends through Resend", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response("{}"),
    );

    await resendMailer(config, fetch)(mail);

    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect(init).toMatchObject({
      method: "POST",
      headers: { authorization: "Bearer re_test" },
    });
    expect(JSON.parse(String(init!.body))).toEqual({
      from: config.from,
      ...mail,
    });
  });

  it("fails with the status only", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response("sam@example.test bounced", { status: 422 }),
    );

    await expect(resendMailer(config, fetch)(mail)).rejects.toThrow(
      /^Mail was refused \(HTTP 422\)$/,
    );
  });
});
