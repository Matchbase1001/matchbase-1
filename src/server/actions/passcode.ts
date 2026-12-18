"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isValidPasscode, PASSCODE_LENGTH } from "@/lib/access/passcode-policy";
import { attemptUnlock, lockSensitiveAreas, requireUnlocked, setMemberPasscode } from "@/server/auth/passcode";
import { verifyPassword } from "@/server/auth/password";
import { getSessionUser, RECENT_SIGN_IN_SECONDS, requireEmployer, signedInRecently } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { loadTeam, persistMemberPasscode, verifyLivePassword } from "@/server/db/team-store";
import { db } from "@/server/demo/store";
import { audit } from "@/server/services/audit";
import { rateLimit } from "@/server/util/rate-limit";
import { run, UserFacingError, type ActionResult } from "./result";

const passcodeField = z.string().trim().refine(isValidPasscode, `Your passcode is ${PASSCODE_LENGTH} digits.`);

export async function unlockWithPasscode(passcode: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer();
    if (!rateLimit(`passcode:${ctx.member.id}`, 30, 15 * 60_000).ok) throw new UserFacingError("Too many attempts. Wait a few minutes and try again.");
    const result = await attemptUnlock(ctx.member, String(passcode ?? "").trim());
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: `passcode.${result.status}`, targetType: "member", targetId: ctx.member.id });
    await persistMemberPasscode(ctx.member);
    if (result.status === "no_passcode") throw new UserFacingError("Create your personal passcode first.");
    if (result.status === "locked")
      throw new UserFacingError(`Too many wrong passcodes. Try again after ${new Date(result.until).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" })}.`);
    if (result.status === "wrong") throw new UserFacingError(`That passcode isn't right. ${result.attemptsLeft} ${result.attemptsLeft === 1 ? "try" : "tries"} left before it locks for 15 minutes.`);
    revalidatePath("/employer", "layout");
    return undefined;
  });
}

export async function lockNow(): Promise<ActionResult> {
  return run(async () => {
    await requireEmployer();
    await lockSensitiveAreas();
    revalidatePath("/employer", "layout");
    return undefined;
  });
}

/**
 * Creates or changes the signed-in member's passcode. Needs their account
 * password; members who only sign in with Google or Apple must have signed in
 * within the last few minutes instead.
 */
export async function setMyPasscode(input: { password?: string; passcode: string; confirm: string }): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer();
    const v = z.object({ password: z.string().max(200).optional(), passcode: passcodeField, confirm: z.string().trim() }).parse(input);
    if (v.passcode !== v.confirm) throw new UserFacingError("The passcodes don't match.");
    if (!rateLimit(`passcode-set:${ctx.user.id}`, 10, 15 * 60_000).ok) throw new UserFacingError("Too many attempts. Wait a few minutes and try again.");
    const cred = dataMode() === "demo" ? db().credentials.find((c) => c.userId === ctx.user.id) : undefined;
    if (cred) {
      if (!v.password) throw new UserFacingError("Enter your account password.");
      if (!verifyPassword(v.password, cred.passwordHash)) throw new UserFacingError("Your account password isn't right.");
    } else if (dataMode() !== "demo" && v.password) {
      if (!(await verifyLivePassword(ctx.user.email, v.password))) throw new UserFacingError("Your account password isn't right.");
    } else {
      const session = await getSessionUser();
      if (!signedInRecently(session?.authTime, RECENT_SIGN_IN_SECONDS)) {
        throw new UserFacingError("For your security, confirm it's you by signing in again, then set your passcode.");
      }
    }
    const changing = !!ctx.member.passcodeHash;
    await setMemberPasscode(ctx.member, v.passcode, true);
    await persistMemberPasscode(ctx.member);
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: changing ? "passcode.changed" : "passcode.created", targetType: "member", targetId: ctx.member.id });
    revalidatePath("/employer", "layout");
    return undefined;
  });
}

/** Clears a team member's passcode so they create a new one. Nobody can view an existing passcode. */
export async function resetMemberPasscode(memberId: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("team:manage");
    await requireUnlocked(ctx);
    const m = (await loadTeam(ctx.org.id)).members.find((x) => x.id === memberId);
    if (!m) throw new UserFacingError("Member not found.");
    if (m.role === "owner" && !ctx.access.isOwner) throw new UserFacingError("Only an account owner can reset an owner's passcode.");
    m.passcodeHash = undefined;
    m.passcodeUpdatedAt = new Date().toISOString();
    m.passcodeFailures = 0;
    m.passcodeLockedUntil = undefined;
    await persistMemberPasscode(m);
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "passcode.reset", targetType: "member", targetId: m.id });
    revalidatePath("/employer/team");
    return undefined;
  });
}
