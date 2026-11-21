import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/config/env";

/**
 * Purpose-bound signed tokens for account-less access, e.g. an applicant's
 * private status link. The purpose is part of the signature so a token for
 * one use can't be replayed for another.
 */
function sign(purpose: string, body: string) {
  return createHmac("sha256", env.SESSION_SECRET).update(`${purpose}:${body}`).digest("base64url").slice(0, 32);
}

export function createToken(purpose: string, subject: string, ttlDays = 90): string {
  const body = Buffer.from(JSON.stringify({ s: subject, e: Math.floor(Date.now() / 1000) + ttlDays * 86_400 })).toString("base64url");
  return `${body}.${sign(purpose, body)}`;
}

export function verifyToken(purpose: string, token: string): string | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = Buffer.from(sign(purpose, body));
  const actual = Buffer.from(sig);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as { s?: unknown; e?: unknown };
    if (typeof p.s !== "string" || typeof p.e !== "number" || p.e < Date.now() / 1000) return null;
    return p.s;
  } catch {
    return null;
  }
}

export const APPLICANT_STATUS_PURPOSE = "applicant-status";
export const EMPLOYMENT_VERIFY_PURPOSE = "employment-verify";
