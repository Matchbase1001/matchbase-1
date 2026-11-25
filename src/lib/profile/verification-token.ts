import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Opaque link secret. Only the hash is stored. */
export function createVerificationSecret() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashVerificationSecret(token) };
}

export function hashVerificationSecret(token: string) {
  return createHash("sha256").update(token).digest("base64url");
}

export function verificationSecretsMatch(storedHash: string, token: string) {
  const actual = Buffer.from(hashVerificationSecret(token));
  const expected = Buffer.from(storedHash);
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}
