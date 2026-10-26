import "server-only";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { env } from "@/config/env";

const TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;

interface PendingCode {
  hash: Buffer;
  expiresAt: number;
  attempts: number;
}

const g = globalThis as unknown as { __mbVerifyCodes?: Map<string, PendingCode> };
function pendingCodes(): Map<string, PendingCode> {
  return (g.__mbVerifyCodes ??= new Map());
}

function key(orgId: string, email: string) {
  return `${orgId}\0${email}`;
}

function hashCode(orgId: string, email: string, code: string): Buffer {
  return createHmac("sha256", env.SESSION_SECRET).update(`fully-verify-email\0${orgId}\0${email}\0${code}`).digest();
}

export function issueVerificationEmailCode(orgId: string, email: string): string {
  const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
  pendingCodes().set(key(orgId, email), { hash: hashCode(orgId, email, code), expiresAt: Date.now() + TTL_MS, attempts: 0 });
  return code;
}

export function consumeVerificationEmailCode(orgId: string, email: string, code: string): "ok" | "mismatch" | "expired" | "missing" | "locked" {
  if (!/^\d{6}$/.test(code)) return "mismatch";
  const entry = pendingCodes().get(key(orgId, email));
  const actual = hashCode(orgId, email, code);
  if (!entry) return "missing";
  if (entry.expiresAt <= Date.now()) {
    pendingCodes().delete(key(orgId, email));
    return "expired";
  }
  const match = actual.length === entry.hash.length && timingSafeEqual(actual, entry.hash);
  if (!match) {
    entry.attempts += 1;
    if (entry.attempts >= MAX_ATTEMPTS) {
      pendingCodes().delete(key(orgId, email));
      return "locked";
    }
    return "mismatch";
  }
  pendingCodes().delete(key(orgId, email));
  return "ok";
}

export function __resetVerificationEmailCodesForTests() {
  pendingCodes().clear();
}
