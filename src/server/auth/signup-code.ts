import "server-only";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { env, integrations } from "@/config/env";

/**
 * One-time signup codes. Only a hash is kept, bound to the email address.
 * There is no mail sender in this app — see signupCodeDeliveryAvailable.
 * Never log the code.
 */

const TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;

export type SignupCodeResult = "ok" | "mismatch" | "expired" | "locked" | "missing";

interface PendingCode {
  hash: Buffer;
  expiresAt: number;
  attempts: number;
}

const g = globalThis as unknown as { __mbSignupCodes?: Map<string, PendingCode> };
function pendingCodes(): Map<string, PendingCode> {
  return (g.__mbSignupCodes ??= new Map());
}

function hashCode(email: string, code: string): Buffer {
  return createHmac("sha256", env.SESSION_SECRET).update(`signup-email-code\0${email}\0${code}`).digest();
}

function dummyHash(): Buffer {
  return createHmac("sha256", env.SESSION_SECRET).update("signup-email-code-dummy").digest();
}

export function formatSignupCode(n: number): string {
  return n.toString().padStart(6, "0");
}

/** Replaces any previous code for this email. Returns the plaintext code once. */
export function issueSignupCode(email: string): string {
  const code = formatSignupCode(randomInt(0, 1_000_000));
  pendingCodes().set(email, { hash: hashCode(email, code), expiresAt: Date.now() + TTL_MS, attempts: 0 });
  return code;
}

/** Checks the code for this email. A match is single-use and removed immediately. */
export function consumeSignupCode(email: string, code: string): SignupCodeResult {
  if (!/^\d{6}$/.test(code)) return "mismatch";
  const actual = hashCode(email, code);
  const entry = pendingCodes().get(email);
  if (!entry) {
    timingSafeEqual(actual, dummyHash());
    return "missing";
  }
  if (entry.expiresAt <= Date.now()) {
    pendingCodes().delete(email);
    if (actual.length === entry.hash.length) timingSafeEqual(actual, entry.hash);
    return "expired";
  }
  const match = actual.length === entry.hash.length && timingSafeEqual(actual, entry.hash);
  if (!match) {
    entry.attempts += 1;
    if (entry.attempts >= MAX_ATTEMPTS) {
      pendingCodes().delete(email);
      return "locked";
    }
    return "mismatch";
  }
  pendingCodes().delete(email);
  return "ok";
}

export function signupCodeError(result: Exclude<SignupCodeResult, "ok">): string {
  switch (result) {
    case "expired":
      return "That code has expired. Request a new one.";
    case "locked":
      return "Too many incorrect attempts. Request a new code.";
    case "missing":
      return "Request a verification code for this email first.";
    case "mismatch":
      return "That code doesn't match.";
  }
}

/**
 * No email provider is wired up. In demo or development the caller may show the
 * code in the UI, labelled as a demo delivery — never as a sent email.
 */
export function signupCodeDeliveryAvailable(): { ok: true } | { ok: false; error: string } {
  if (integrations.email) {
    return { ok: false, error: "Email delivery isn't available in this build, so a verification code can't be sent." };
  }
  if (env.APP_DATA_MODE === "demo" || env.NODE_ENV === "development") return { ok: true };
  return { ok: false, error: "Email isn't configured, so a verification code can't be sent." };
}

export function __resetSignupCodesForTests() {
  pendingCodes().clear();
}
