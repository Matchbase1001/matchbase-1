import "server-only";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { env } from "@/config/env";
import { applyAttempt, isValidPasscode, lockedUntil, PASSCODE_LENGTH, UNLOCK_MINUTES } from "@/lib/access/passcode-policy";
import type { OrgMember } from "@/lib/domain/types";
import { UNLOCK_COOKIE } from "./cookie-name";
import { hashPassword, verifyPassword } from "./password";
import type { Permission } from "./permissions";
import { AuthorizationError, requireEmployer, type EmployerContext } from "./session";

/**
 * Personal passcodes guard sensitive areas (billing, team, settings) on top of
 * permissions. Passcodes are stored hashed; a correct passcode sets a signed,
 * httpOnly cookie bound to the member that unlocks those areas for 15 minutes.
 */

interface UnlockPayload {
  mid: string;
  /** Passcode version: resetting or changing the passcode invalidates earlier unlocks. */
  v: string;
  exp: number;
}

function sign(data: string) {
  return createHmac("sha256", `${env.SESSION_SECRET}:passcode-unlock`).update(data).digest("base64url");
}

export function encodeUnlock(payload: UnlockPayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function decodeUnlock(token: string | undefined): UnlockPayload | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = Buffer.from(sign(body));
  const actual = Buffer.from(sig);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as UnlockPayload;
    return typeof p.mid === "string" && typeof p.v === "string" && typeof p.exp === "number" ? p : null;
  } catch {
    return null;
  }
}

export function hashPasscode(code: string): string {
  if (!isValidPasscode(code)) throw new Error(`Passcodes are ${PASSCODE_LENGTH} digits.`);
  return hashPassword(code);
}

export function generatePasscode(): string {
  return randomInt(0, 10 ** PASSCODE_LENGTH)
    .toString()
    .padStart(PASSCODE_LENGTH, "0");
}

export function unlockValidFor(member: OrgMember, token: string | undefined, now = Date.now()): boolean {
  const p = decodeUnlock(token);
  return !!p && !!member.passcodeHash && p.mid === member.id && p.v === (member.passcodeUpdatedAt ?? "") && p.exp > now / 1000;
}

export async function isUnlocked(ctx: EmployerContext): Promise<boolean> {
  return unlockValidFor(ctx.member, (await cookies()).get(UNLOCK_COOKIE)?.value);
}

async function setUnlockCookie(member: OrgMember) {
  (await cookies()).set(UNLOCK_COOKIE, encodeUnlock({ mid: member.id, v: member.passcodeUpdatedAt ?? "", exp: Math.floor(Date.now() / 1000) + UNLOCK_MINUTES * 60 }), {
    httpOnly: true,
    sameSite: "strict",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: UNLOCK_MINUTES * 60,
  });
}

/** For server actions in sensitive areas. Also slides the 15-minute window forward. */
export async function requireUnlocked(ctx: EmployerContext): Promise<void> {
  if (!(await isUnlocked(ctx))) throw new AuthorizationError("Enter your personal passcode to unlock this area, then try again.");
  await setUnlockCookie(ctx.member);
}

/** Permission check followed by the passcode unlock check, for actions in billing, team and settings. */
export async function requireSensitive(permission: Permission): Promise<EmployerContext> {
  const ctx = await requireEmployer(permission);
  await requireUnlocked(ctx);
  return ctx;
}

export async function lockSensitiveAreas() {
  (await cookies()).delete(UNLOCK_COOKIE);
}

export type UnlockOutcome = { status: "unlocked" } | { status: "wrong"; attemptsLeft: number } | { status: "locked"; until: string } | { status: "no_passcode" };

/** Checks a passcode for the signed-in member. `member` must be the stored record so failures persist. */
export async function attemptUnlock(member: OrgMember, code: string, now = new Date()): Promise<UnlockOutcome> {
  if (!member.passcodeHash) return { status: "no_passcode" };
  const locked = lockedUntil(member, now);
  if (locked) return { status: "locked", until: locked.toISOString() };
  const correct = isValidPasscode(code) && verifyPassword(code, member.passcodeHash);
  const result = applyAttempt(member, correct, now);
  member.passcodeFailures = result.next.passcodeFailures;
  member.passcodeLockedUntil = result.next.passcodeLockedUntil;
  if (result.outcome === "unlocked") {
    await setUnlockCookie(member);
    return { status: "unlocked" };
  }
  if (result.outcome === "locked") return { status: "locked", until: member.passcodeLockedUntil! };
  return { status: "wrong", attemptsLeft: result.attemptsLeft };
}

/** Sets a new passcode and unlocks for the member who set it. */
export async function setMemberPasscode(member: OrgMember, code: string, unlock: boolean) {
  member.passcodeHash = hashPasscode(code);
  member.passcodeUpdatedAt = new Date().toISOString();
  member.passcodeFailures = 0;
  member.passcodeLockedUntil = undefined;
  if (unlock) await setUnlockCookie(member);
}
