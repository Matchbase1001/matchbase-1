import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { env } from "@/config/env";

/**
 * Single-use password reset links. Only a hash of the token is kept.
 * There is no mail sender in this app — callers show the link in demo mode
 * and must not describe it as an email that was sent. Never log the token.
 */

const TTL_MS = 30 * 60_000;

export type ResetSite = "seeker" | "employer";

interface PendingReset {
  userId: string;
  site: ResetSite;
  expiresAt: number;
}

const g = globalThis as unknown as { __mbPasswordResets?: Map<string, PendingReset> };
function pending(): Map<string, PendingReset> {
  return (g.__mbPasswordResets ??= new Map());
}

function hashToken(token: string): string {
  return createHmac("sha256", env.SESSION_SECRET).update(`password-reset\0${token}`).digest("base64url");
}

export function resetPath(site: ResetSite, token: string): string {
  const encoded = encodeURIComponent(token);
  return site === "employer" ? `/employers/reset-password/${encoded}` : `/reset-password/${encoded}`;
}

/** Replaces any unused link for this account. Returns the plaintext token once. */
export function issuePasswordReset(userId: string, site: ResetSite): string {
  for (const [key, entry] of pending()) {
    if (entry.userId === userId) pending().delete(key);
  }
  const token = randomBytes(32).toString("base64url");
  pending().set(hashToken(token), { userId, site, expiresAt: Date.now() + TTL_MS });
  return token;
}

/** Reads a link without using it up, so the page can be refreshed. */
export function readPasswordReset(token: string): { userId: string; site: ResetSite } | null {
  const key = hashToken(token);
  const entry = pending().get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    pending().delete(key);
    return null;
  }
  return { userId: entry.userId, site: entry.site };
}

/** Checks the link and removes it. A second use fails. */
export function consumePasswordReset(token: string): { userId: string; site: ResetSite } | null {
  const found = readPasswordReset(token);
  if (!found) return null;
  pending().delete(hashToken(token));
  return found;
}

export function __resetPasswordResetsForTests() {
  pending().clear();
}
