import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "@/config/env";

/**
 * Handing a website sign-in back to the phone app.
 *
 * The app opens the website (Google sign-in, or sign-up with an emailed code)
 * in a private in-app browser. When the website finishes, it sends the browser
 * to matchbase://auth with a one-time code. The code is encrypted (it carries
 * the new session), lasts two minutes, works once, and only for the app that
 * started the sign-in: the app keeps a random "verifier" and the website only
 * ever saw its SHA-256 hash (the "challenge"), the same idea as OAuth PKCE.
 */

export const MOBILE_HANDOFF_COOKIE = "mb_mobile_handoff";
/** Where the finished sign-in goes. Fixed, so the start link can't send sessions anywhere else. */
export const MOBILE_RETURN_URL = "matchbase://auth";
export const HANDOFF_START_SECONDS = 20 * 60;
const CODE_SECONDS = 120;

export interface HandoffStart {
  challenge: string;
  tab: "candidate" | "employer";
}

export interface HandoffSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
}

interface CodePayload extends HandoffSession {
  challenge: string;
  exp: number;
}

const key = () => createHash("sha256").update(`${env.SESSION_SECRET}:mobile-handoff:v1`).digest();

/** A verifier's challenge: base64url SHA-256, as the app computes it. */
export function challengeFor(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function isValidChallenge(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43,128}$/.test(value);
}

export function sealHandoffCode(session: HandoffSession, challenge: string, now = Date.now()): string {
  const payload: CodePayload = { ...session, challenge, exp: Math.floor(now / 1000) + CODE_SECONDS };
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return ["m1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export type OpenResult = { ok: true; session: HandoffSession } | { ok: false; reason: "invalid" | "expired" | "verifier" };

/** Opens a handoff code with the app's verifier. Doesn't check single use; the caller does. */
export function openHandoffCode(code: string, verifier: string, now = Date.now()): OpenResult {
  const [v, iv, tag, body] = code.split(".");
  if (v !== "m1" || !iv || !tag || !body) return { ok: false, reason: "invalid" };
  let payload: CodePayload;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    payload = JSON.parse(Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8")) as CodePayload;
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (payload.exp < now / 1000) return { ok: false, reason: "expired" };
  const expected = Buffer.from(payload.challenge);
  const actual = Buffer.from(challengeFor(verifier));
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return { ok: false, reason: "verifier" };
  return { ok: true, session: { accessToken: payload.accessToken, refreshToken: payload.refreshToken, expiresAt: payload.expiresAt } };
}

/** The address the app opens when sign-in fails or is cancelled. */
export function mobileReturn(params: Record<string, string>): string {
  return `${MOBILE_RETURN_URL}?${new URLSearchParams(params).toString()}`;
}
