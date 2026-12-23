// Sending mail through Resend's HTTP API. Server only.

export type Mail = { to: string; subject: string; text: string };
export type Mailer = (mail: Mail) => Promise<void>;
export type MailConfig = { apiKey: string; from: string };

const TIMEOUT_MS = 10_000;

/** Mail is off unless both `RESEND_API_KEY` and `MAIL_FROM` are set. */
export function mailConfig(
  env: Record<string, string | undefined>,
): MailConfig | undefined {
  const { RESEND_API_KEY: apiKey, MAIL_FROM: from } = env;
  return apiKey && from ? { apiKey, from } : undefined;
}

export const resendMailer =
  ({ apiKey, from }: MailConfig, send: typeof fetch = fetch): Mailer =>
  async (mail) => {
    const response = await send("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ from, ...mail }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Not the reply: it can repeat the address.
    if (!response.ok) {
      throw new Error(`Mail was refused (HTTP ${response.status})`);
    }
  };
