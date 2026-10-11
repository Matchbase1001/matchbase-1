"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { checkLimit } from "@/lib/billing/plans";
import type { OrgRole } from "@/lib/domain/types";
import { hashPassword } from "@/server/auth/password";
import { getSessionUser, requireEmployer, startSession, type EmployerContext } from "@/server/auth/session";
import { createToken, verifyToken } from "@/server/auth/tokens";
import { commit, db } from "@/server/demo/store";
import { audit } from "@/server/services/audit";
import { newId } from "@/server/util/ids";
import { rateLimit } from "@/server/util/rate-limit";
import { run, UserFacingError, type ActionResult } from "./result";

const INVITE_PURPOSE = "org-invite";
const ROLES = ["owner", "admin", "recruiter", "hiring_manager"] as const;

function ownersOf(orgId: string) {
  return db().members.filter((m) => m.orgId === orgId && m.role === "owner");
}

function assertCanAssign(ctx: EmployerContext, role: OrgRole) {
  if (role === "owner" && ctx.member.role !== "owner") throw new UserFacingError("Only an owner can make someone an owner.");
}

function validJobIds(ctx: EmployerContext, ids: string[]) {
  const own = new Set(
    db()
      .jobs.filter((j) => j.orgId === ctx.org.id)
      .map((j) => j.id),
  );
  return ids.filter((id) => own.has(id));
}

export async function inviteMember(input: { email: string; role: OrgRole; title?: string; assignedJobIds?: string[] }): Promise<ActionResult<{ link: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("team:manage");
    const v = z
      .object({ email: z.email("Enter a valid email address.").max(120), role: z.enum(ROLES), title: z.string().trim().max(60).optional(), assignedJobIds: z.array(z.string()).max(100).optional() })
      .parse({ ...input, email: input.email.trim().toLowerCase() });
    assertCanAssign(ctx, v.role);
    const state = db();
    const seats = state.members.filter((m) => m.orgId === ctx.org.id).length + state.orgInvitations.filter((i) => i.orgId === ctx.org.id && i.status === "pending").length;
    const limit = checkLimit(ctx.plan, "seats", seats);
    if (!limit.allowed) throw new UserFacingError(`${limit.reason} Upgrade or remove a member to invite more people.`);
    const existingUser = state.users.find((u) => u.email.toLowerCase() === v.email);
    if (existingUser && state.members.some((m) => m.orgId === ctx.org.id && m.userId === existingUser.id)) throw new UserFacingError("This person is already a member.");
    if (state.orgInvitations.some((i) => i.orgId === ctx.org.id && i.email === v.email && i.status === "pending")) throw new UserFacingError("There's already a pending invitation for this email.");
    if (!rateLimit(`team-invite:${ctx.org.id}`, 30, 86_400_000).ok) throw new UserFacingError("Too many invitations today. Try again tomorrow.");

    const inv = {
      id: newId("oinv"),
      orgId: ctx.org.id,
      email: v.email,
      role: v.role,
      invitedBy: ctx.user.id,
      createdAt: new Date().toISOString(),
      status: "pending" as const,
      title: v.title,
      assignedJobIds: v.role === "hiring_manager" ? validJobIds(ctx, v.assignedJobIds ?? []) : [],
    };
    state.orgInvitations.unshift(inv);
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "team.invited", targetType: "invitation", targetId: inv.id, detail: `${v.email} as ${v.role}` });
    commit();
    revalidatePath("/employer/team");
    return { link: `/join/${createToken(INVITE_PURPOSE, inv.id, 14)}` };
  });
}

export async function inviteLink(invitationId: string): Promise<ActionResult<{ link: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("team:manage");
    const inv = db().orgInvitations.find((i) => i.id === invitationId && i.orgId === ctx.org.id && i.status === "pending");
    if (!inv) throw new UserFacingError("Invitation not found.");
    return { link: `/join/${createToken(INVITE_PURPOSE, inv.id, 14)}` };
  });
}

export async function revokeInvitation(invitationId: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("team:manage");
    const inv = db().orgInvitations.find((i) => i.id === invitationId && i.orgId === ctx.org.id);
    if (!inv || inv.status !== "pending") throw new UserFacingError("Invitation not found.");
    inv.status = "revoked";
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "team.invitation_revoked", targetType: "invitation", targetId: inv.id });
    commit();
    revalidatePath("/employer/team");
    return undefined;
  });
}

export async function updateMember(memberId: string, input: { role: OrgRole; title: string; assignedJobIds: string[] }): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("team:manage");
    const m = db().members.find((x) => x.id === memberId && x.orgId === ctx.org.id);
    if (!m) throw new UserFacingError("Member not found.");
    const v = z.object({ role: z.enum(ROLES), title: z.string().trim().max(60), assignedJobIds: z.array(z.string()).max(200) }).parse(input);
    if (m.role === "owner" && ctx.member.role !== "owner") throw new UserFacingError("Only an owner can change another owner.");
    assertCanAssign(ctx, v.role);
    if (m.role === "owner" && v.role !== "owner" && ownersOf(ctx.org.id).length === 1) throw new UserFacingError("An organisation needs at least one owner. Make someone else an owner first.");
    const before = m.role;
    m.role = v.role;
    m.title = v.title;
    m.assignedJobIds = v.role === "hiring_manager" ? validJobIds(ctx, v.assignedJobIds) : [];
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "team.member_updated", targetType: "member", targetId: m.id, detail: before !== v.role ? `${before} → ${v.role}` : "details updated" });
    commit();
    revalidatePath("/employer", "layout");
    return undefined;
  });
}

export async function removeMember(memberId: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer("team:manage");
    const state = db();
    const idx = state.members.findIndex((x) => x.id === memberId && x.orgId === ctx.org.id);
    if (idx < 0) throw new UserFacingError("Member not found.");
    const m = state.members[idx];
    if (m.role === "owner" && ctx.member.role !== "owner") throw new UserFacingError("Only an owner can remove another owner.");
    if (m.role === "owner" && ownersOf(ctx.org.id).length === 1) throw new UserFacingError("You can't remove the only owner.");
    if (m.userId === ctx.user.id) throw new UserFacingError("You can't remove yourself. Ask another administrator.");
    state.members.splice(idx, 1);
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "team.member_removed", targetType: "member", targetId: m.id });
    commit();
    revalidatePath("/employer/team");
    return undefined;
  });
}

// ---------------------------------------------------------------------------
// Accepting an invitation (/join/[token])
// ---------------------------------------------------------------------------

function loadInvitation(token: string) {
  const id = verifyToken(INVITE_PURPOSE, token);
  const inv = id ? db().orgInvitations.find((i) => i.id === id) : undefined;
  if (!inv || inv.status !== "pending") throw new UserFacingError("This invitation link is invalid, expired or has already been used.");
  return inv;
}

function addMembership(inv: ReturnType<typeof loadInvitation>, userId: string) {
  const state = db();
  if (!state.members.some((m) => m.orgId === inv.orgId && m.userId === userId)) {
    state.members.push({ id: newId("mem"), orgId: inv.orgId, userId, role: inv.role, title: inv.title ?? "", assignedJobIds: inv.assignedJobIds ?? [], joinedAt: new Date().toISOString() });
  }
  inv.status = "accepted";
  audit({ orgId: inv.orgId, actorId: userId, action: "team.invitation_accepted", targetType: "invitation", targetId: inv.id });
  commit();
}

export async function acceptInvitation(token: string): Promise<ActionResult> {
  const res = await run(async () => {
    const inv = loadInvitation(token);
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in first.");
    if (session.user.email.toLowerCase() !== inv.email) throw new UserFacingError(`This invitation was sent to ${inv.email}. Sign in with that email address.`);
    addMembership(inv, session.user.id);
    await startSession(session.user.id, inv.orgId);
    return undefined;
  });
  if (res.ok) redirect("/employer/dashboard");
  return res;
}

export async function joinWithNewAccount(token: string, input: { name: string; password: string }): Promise<ActionResult> {
  const res = await run(async () => {
    const inv = loadInvitation(token);
    const v = z.object({ name: z.string().trim().min(2, "Enter your full name.").max(80), password: z.string().min(10, "Use at least 10 characters.").max(200) }).parse(input);
    const state = db();
    if (state.users.some((u) => u.email.toLowerCase() === inv.email)) throw new UserFacingError("An account with this email already exists. Sign in to accept.");
    const user = { id: newId("usr"), email: inv.email, name: v.name, createdAt: new Date().toISOString(), isDemo: false };
    state.users.push(user);
    state.credentials.push({ userId: user.id, passwordHash: hashPassword(v.password) });
    addMembership(inv, user.id);
    await startSession(user.id, inv.orgId);
    return undefined;
  });
  if (res.ok) redirect("/employer/dashboard");
  return res;
}
