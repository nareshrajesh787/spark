// @vitest-environment node
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db/client";
import {
  account,
  mustVerifyEmail,
  rateLimit,
  session,
  user,
} from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import type { Mail } from "@/mail/send";
import { captureConsole } from "./console-testing";
import { BASE_URL, cookieFrom, post, signUpBody, testAuth } from "./testing";
import { emailStanding } from "./verification";

const ENV = { RESEND_API_KEY: "re_test", MAIL_FROM: "mail@example.test" };
const EMAIL = "sam@example.test";

describe("email verification and password reset", () => {
  let db: Db;
  let sent: Mail[];
  let pending: Promise<unknown>[];
  let auth: ReturnType<typeof testAuth>;
  const send = vi.fn(async (mail: Mail) => void sent.push(mail));
  const mail = () => ({
    send,
    background: (task: Promise<unknown>) => void pending.push(task),
  });

  beforeEach(async () => {
    db = await createTestDb();
    sent = [];
    pending = [];
    send.mockClear();
    auth = testAuth(db, { mail: mail() });
  });

  const signUp = async () => {
    const response = await auth.handler(post("/sign-up/email", signUpBody()));
    expect(response.status).toBe(200);
    await Promise.all(pending);
    return cookieFrom(response.headers);
  };
  const linkIn = ({ text }: Mail) => new URL(text.match(/https?:\/\/\S+/)![0]);
  const theUser = async () => (await db.select().from(user))[0]!;
  const standing = async (env = ENV) =>
    emailStanding(db, (await theUser()).id, env);

  it("does nothing new while mail is off", async () => {
    auth = testAuth(db);
    await signUp();

    expect(await db.select().from(mustVerifyEmail)).toEqual([]);
    expect(await standing({} as typeof ENV)).toBe("off");
    captureConsole();
    const reset = await auth.handler(
      post("/request-password-reset", { email: EMAIL }),
    );
    expect(reset.status).toBe(400);
  });

  it("requires a new password account to verify, and mails a link", async () => {
    await signUp();

    expect(sent).toMatchObject([{ to: EMAIL }]);
    expect(await standing()).toBe("required");

    const clicked = await auth.handler(new Request(linkIn(sent[0]!)));

    expect(clicked.status).toBeLessThan(400);
    expect((await theUser()).emailVerified).toBe(true);
    expect(await standing()).toBe("verified");
  });

  it("only asks an account made before mail was on", async () => {
    const off = testAuth(db);
    await off.handler(post("/sign-up/email", signUpBody()));

    expect(await standing()).toBe("asked");
  });

  it("counts a Google account as verified", async () => {
    await signUp();
    const { id } = await theUser();
    await db.insert(account).values({
      id: "g",
      userId: id,
      accountId: "google-sub",
      providerId: "google",
    });

    expect(await standing()).toBe("verified");
  });

  const askReset = (email: string) =>
    auth.handler(
      post("/request-password-reset", {
        email,
        redirectTo: "/reset-password",
      }),
    );

  it("answers the same for an address with no account", async () => {
    await signUp();
    sent = [];
    captureConsole();

    const known = await askReset(EMAIL);
    const unknown = await askReset("nobody@example.test");

    expect(unknown.status).toBe(known.status);
    expect(await unknown.json()).toEqual(await known.json());
    await Promise.all(pending);
    expect(sent).toMatchObject([{ to: EMAIL }]);
  });

  it("does not make the asker wait for the mail", async () => {
    await signUp();
    send.mockImplementationOnce(() => new Promise<undefined>(() => {}));

    expect((await askReset(EMAIL)).status).toBe(200);
  });

  it("logs a failed send without the address or link", async () => {
    await signUp();
    pending = [];
    send.mockRejectedValueOnce(new Error("Mail was refused (HTTP 500)"));
    const logged = captureConsole();

    await askReset(EMAIL);
    await Promise.all(pending);

    expect(logged()).toMatch(/Sending mail failed/);
    expect(logged()).not.toMatch(/sam@|reset-password/);
  });

  it("resets the password, ends old sessions and verifies the address", async () => {
    await signUp();
    sent = [];
    await askReset(EMAIL);
    await Promise.all(pending);
    const link = linkIn(sent[0]!);
    const back = await auth.handler(new Request(link));
    const token = new URL(
      back.headers.get("location")!,
      BASE_URL,
    ).searchParams.get("token")!;

    const reset = await auth.handler(
      post("/reset-password", { token, newPassword: "a-new-long-password" }),
    );

    expect(reset.status).toBe(200);
    // What the form tells a spent link by.
    const again = await auth.handler(
      post("/reset-password", { token, newPassword: "a-new-long-password" }),
    );
    expect(await again.json()).toMatchObject({ code: "INVALID_TOKEN" });
    expect(await db.select().from(session)).toEqual([]);
    expect(await standing()).toBe("verified");
    const signIn = await auth.handler(
      post("/sign-in/email", {
        email: EMAIL,
        password: "a-new-long-password",
      }),
    );
    expect(signIn.status).toBe(200);
  });

  it.each(["/request-password-reset", "/send-verification-email"])(
    "allows %s five times an hour",
    async (path) => {
      auth = testAuth(db, { mail: mail(), rateLimit: true });
      captureConsole();
      const statuses = [];
      for (let n = 0; n < 6; n++) {
        const request = post(path, { email: "nobody@example.test" });
        request.headers.set("x-forwarded-for", "203.0.113.7");
        statuses.push((await auth.handler(request)).status);
      }

      expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    },
    15_000,
  );

  it("mails one account five times an hour, whoever asks", async () => {
    await signUp();
    sent = [];

    for (let n = 0; n < 6; n++) await askReset(EMAIL);
    await Promise.all(pending);

    // The sign-up mail was the first of the five.
    expect(sent).toHaveLength(4);
  });

  it("mails it again an hour later", async () => {
    let time = new Date("2026-12-02T12:00:00Z");
    auth = testAuth(db, { mail: mail(), now: () => time });
    await signUp();
    for (let n = 0; n < 6; n++) await askReset(EMAIL);
    await Promise.all(pending);
    sent = [];

    time = new Date("2026-12-02T13:00:01Z");
    await askReset(EMAIL);
    await Promise.all(pending);

    expect(sent).toHaveLength(1);
  });

  it("drops mail counts once their hour is over", async () => {
    const time = new Date("2026-12-02T12:00:00Z");
    auth = testAuth(db, { mail: mail(), now: () => time });
    await db
      .insert(rateLimit)
      .values({ id: "old", key: "mail:gone", count: 1, lastRequest: 0 });

    await signUp();

    expect(await db.select().from(rateLimit)).not.toContainEqual(
      expect.objectContaining({ key: "mail:gone" }),
    );
  });

  it("logs a failure to mark an account as having to verify", async () => {
    await db.execute(sql`drop table must_verify_email`);
    const logged = captureConsole();

    await signUp();

    expect(logged()).toMatch(/Requiring verification failed/);
    expect(logged()).not.toMatch(/sam@/);
  });

  it("is deleted with the account", async () => {
    await signUp();
    await db.delete(user).where(eq(user.id, (await theUser()).id));

    expect(await db.select().from(mustVerifyEmail)).toEqual([]);
  });
});
