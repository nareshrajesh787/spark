// A stand-in for Google: signs ID tokens with a local key and serves that key
// where the Google provider fetches Google's. Tests only.
import { generateKeyPairSync, sign } from "node:crypto";
import { vi } from "vitest";

export const GOOGLE = { clientId: "test-client-id", clientSecret: "test" };

const base64url = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

export function fakeGoogle() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1" };
  vi.stubGlobal("fetch", async () => Response.json({ keys: [jwk] }));

  return function idToken(claims: object = {}) {
    const now = Math.floor(Date.now() / 1000);
    const signed = [
      base64url({ alg: "RS256", kid: "k1" }),
      base64url({
        iss: "https://accounts.google.com",
        aud: GOOGLE.clientId,
        sub: "google-sub-1",
        email: "gia@example.test",
        email_verified: true,
        name: "Gia",
        iat: now,
        exp: now + 600,
        ...claims,
      }),
    ].join(".");
    const signature = sign("RSA-SHA256", Buffer.from(signed), privateKey);
    return `${signed}.${signature.toString("base64url")}`;
  };
}
