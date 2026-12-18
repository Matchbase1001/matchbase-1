"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { checkLimit } from "@/lib/billing/plans";
import { describeLocations, locationsWithin, resolveAccess, roleForSet } from "@/lib/access/member-access";
import { isValidPasscode, PASSCODE_LENGTH } from "@/lib/access/passcode-policy";
import { isFullAccess, normalisePermissions } from "@/lib/access/permissions";
import type { MemberLocations, OrgInvitation, OrgMember, OrgRole } from "@/lib/domain/types";
import { hashPasscode, requireSensitive } from "@/server/auth/passcode";
import { linkIdentity } from "@/server/auth/oauth-accounts";
import { clearPendingSignup, readPendingSignup } from "@/server/auth/oauth-signup";
import { hashPassword } from "@/server/auth/password";
import { getSessionUser, startSession, type EmployerContext } from "@/server/auth/session";
import { createToken, verifyToken } from "@/server/auth/tokens";
import { dataMode } from "@/server/db/mode";
import {
  acceptInvitationMembership,
  deleteMember,
  findUserIdByEmail,
  getPendingInvitation,
  insertInvitation,
  loadTeam,
  saveMember,
  setInvitationStatus,
  type TeamSnapshot,
} from "@/server/db/team-store";
import { commit, db } from "@/server/demo/store";
import { listOrgJobs } from "@/server/queries/hiring-data";
import { orgPermissionSets } from "@/server/queries/team";
import { audit } from "@/server/services/audit";
import { newId } from "@/server/util/ids";
import { rateLimit } from "@/server/util/rate-limit";
import { run, UserFacingError, type ActionResult } from "./result";

const INVITE_PURPOSE = "org-invite";

/** What a manager chooses for a team member, in the order of the Add team member form. */
export interface MemberAccessInput {
  title: string;
  phone: string;
  legalName: string;
  /** "owner" (account owner) or a permission set id. */
  access: string;
  locations: MemberLocations;
  assignedJobIds: string[];
  authorisedRepresentative: boolean;
}

const AccessSchema = z.object({
  title: z.string().trim().max(60),
  phone: z
    .string()
    .trim()
    .max(30)
    .refine((p) => p === "" || /^\+?[\d\s()-]{6,}$/.test(p), "Enter a valid phone number."),
  legalName: z.string().trim().max(120),
  access: z.string().min(1, "Choose a permission set."),
  locations: z.union([z.literal("all"), z.array(z.string().trim().min(1).max(80)).max(50)]),
  assignedJobIds: z.array(z.string()).max(200),
  authorisedRepresentative: z.boolean(),
});

function ownersOf(team: TeamSnapshot) {
  return team.members.filter((m) => m.role === "owner");
}

async function validJobIds(ctx: EmployerContext, ids: string[]) {
  const own = new Set((await listOrgJobs(ctx)).map((j) => j.id));
  return ids.filter((id) => own.has(id));
}

/** Permission sets for this organisation: built-ins are created on first use in demo mode. */
function setsFor(ctx: EmployerContext, team: TeamSnapshot) {
  return dataMode() === "demo" ? orgPermissionSets(ctx.org.id) : team.permissionSets;
}

/** Turns the access choice into a role and permission set, enforcing who may grant what. */
function resolveChoice(ctx: EmployerContext, team: TeamSnapshot, choice: string): { role: OrgRole; setId?: string; fullAccess: boolean; assignedJobsOnly: boolean } {
  if (choice === "owner") {
    if (!ctx.access.isOwner) throw new UserFacingError("Only an account owner can make someone an account owner.");
    return { role: "owner", fullAccess: true, assignedJobsOnly: false };
  }
  const set = setsFor(ctx, team).find((s) => s.id === choice);
  if (!set) throw new UserFacingError("That permission set no longer exists. Refresh and try again.");
  if (!ctx.access.isOwner) {
    const perms = normalisePermissions(set.permissions);
    if (perms.includes("billing:manage")) throw new UserFacingError("Only an account owner can give someone a permission set that includes billing.");
    if (perms.some((p) => !ctx.can(p))) throw new UserFacingError("You can't give someone access you don't have yourself.");
  }
  return { role: roleForSet(set), setId: set.id, fullAccess: isFullAccess(set.permissions), assignedJobsOnly: set.assignedJobsOnly };
}

function resolveLocations(ctx: EmployerContext, role: OrgRole, requested: MemberLocations, current?: MemberLocations): MemberLocations {
  if (role === "owner") return "all";
  if (!ctx.can("locations:assign")) return current ?? ctx.access.locations;
  if (Array.isArray(requested) && requested.length === 0) throw new UserFacingError("Choose at least one location, or All locations.");
  if (!locationsWithin(ctx.access.locations, requested)) throw new UserFacingError(`You can only give access to your own locations (${describeLocations(ctx.access.locations)}).`);
  return Array.isArray(requested) ? [...new Set(requested)] : "all";
}

function requireRepDetails(email: string | undefined, phone: string, legalName: string) {
  if (!email || !phone || legalName.length < 2) {
    throw new UserFacingError("Authorised representatives need a valid email, a phone number and their full legal name.");
  }
}

function assertCanManage(ctx: EmployerContext, team: TeamSnapshot, m: OrgMember) {
  if (m.role === "owner" && !ctx.access.isOwner) throw new UserFacingError("Only an account owner can change another owner.");
  if (!ctx.access.isOwner && resolveAccess(m, team.permissionSets).permissions.includes("billing:manage")) {
    throw new UserFacingError("Only an account owner can change someone who has billing access.");
  }
}

export async function inviteMember(input: { email: string; passcode?: string } & MemberAccessInput): Promise<ActionResult<{ link: string }>> {
  return run(async () => {
    const ctx = await requireSensitive("team:manage");
    const email = z.email("Enter a valid email address.").max(120).parse(input.email.trim().toLowerCase());
    const v = AccessSchema.parse(input);
    const passcode = (input.passcode ?? "").trim();
    if (passcode && !isValidPasscode(passcode)) throw new UserFacingError(`Personal passcodes are ${PASSCODE_LENGTH} digits.`);
    const team = await loadTeam(ctx.org.id);
    const choice = resolveChoice(ctx, team, v.access);
    const locations = resolveLocations(ctx, choice.role, v.locations);
    const rep = choice.fullAccess || v.authorisedRepresentative;
    if (rep && choice.role !== "owner") requireRepDetails(email, v.phone, v.legalName);

    const seats = team.members.length + team.invitations.length;
    const limit = checkLimit(ctx.plan, "seats", seats);
    if (!limit.allowed) throw new UserFacingError(`${limit.reason} Upgrade or remove a member to invite more people.`);
    const existingUserId = await findUserIdByEmail(email);
    if (existingUserId && team.members.some((m) => m.userId === existingUserId)) throw new UserFacingError("This person is already a member.");
    if (team.invitations.some((i) => i.email === email)) throw new UserFacingError("There's already a pending invitation for this email.");
    if (!rateLimit(`team-invite:${ctx.org.id}`, 30, 86_400_000).ok) throw new UserFacingError("Too many invitations today. Try again tomorrow.");

    const draft = {
      id: newId("oinv"),
      orgId: ctx.org.id,
      email,
      role: choice.role,
      invitedBy: ctx.user.id,
      title: v.title,
      assignedJobIds: choice.assignedJobsOnly ? await validJobIds(ctx, v.assignedJobIds) : [],
      permissionSetId: choice.setId,
      locations,
      authorisedRepresentative: rep,
      phone: v.phone || undefined,
      legalName: v.legalName || undefined,
      passcodeHash: passcode ? hashPasscode(passcode) : undefined,
    };
    const inv = await insertInvitation(draft);
    audit({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: "team.invited",
      targetType: "invitation",
      targetId: inv.id,
      detail: `${email} with ${choice.role === "owner" ? "account owner" : (setsFor(ctx, team).find((s) => s.id === choice.setId)?.name ?? "access")}`,
    });
    revalidatePath("/employer/team");
    return { link: `/join/${createToken(INVITE_PURPOSE, inv.id, 14)}` };
  });
}

export async function inviteLink(invitationId: string): Promise<ActionResult<{ link: string }>> {
  return run(async () => {
    const ctx = await requireSensitive("team:manage");
    const inv = (await loadTeam(ctx.org.id)).invitations.find((i) => i.id === invitationId);
    if (!inv) throw new UserFacingError("Invitation not found.");
    return { link: `/join/${createToken(INVITE_PURPOSE, inv.id, 14)}` };
  });
}

export async function revokeInvitation(invitationId: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireSensitive("team:manage");
    if (!(await setInvitationStatus(ctx.org.id, invitationId, "revoked"))) throw new UserFacingError("Invitation not found.");
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "team.invitation_revoked", targetType: "invitation", targetId: invitationId });
    revalidatePath("/employer/team");
    return undefined;
  });
}

export async function updateMember(memberId: string, input: MemberAccessInput): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireSensitive("team:manage");
    const team = await loadTeam(ctx.org.id);
    const m = team.members.find((x) => x.id === memberId);
    if (!m) throw new UserFacingError("Member not found.");
    const v = AccessSchema.parse(input);
    assertCanManage(ctx, team, m);
    const choice = resolveChoice(ctx, team, v.access);
    if (m.role === "owner" && choice.role !== "owner" && ownersOf(team).length === 1) throw new UserFacingError("An organisation needs at least one account owner. Make someone else an owner first.");
    if (m.userId === ctx.user.id && (choice.role !== m.role || choice.setId !== m.permissionSetId) && !ctx.access.isOwner)
      throw new UserFacingError("You can't change your own permission set. Ask another team manager.");

    const before = resolveAccess(m, team.permissionSets);
    const locations = resolveLocations(ctx, choice.role, v.locations, m.locations ?? "all");
    // Full access always includes authorised representative.
    const rep = choice.fullAccess || v.authorisedRepresentative;
    const email = team.people.get(m.userId)?.email;
    if (rep && !before.authorisedRepresentative && choice.role !== "owner") requireRepDetails(email, v.phone, v.legalName);

    m.role = choice.role;
    m.permissionSetId = choice.setId;
    m.title = v.title;
    m.phone = v.phone || undefined;
    m.legalName = v.legalName || undefined;
    m.locations = locations;
    m.authorisedRepresentative = rep;
    m.assignedJobIds = choice.assignedJobsOnly ? await validJobIds(ctx, v.assignedJobIds) : [];
    const after = resolveAccess(m, team.permissionSets);
    const changes = [
      before.label !== after.label ? `${before.label} → ${after.label}` : null,
      describeLocations(before.locations) !== describeLocations(after.locations) ? `locations: ${describeLocations(after.locations)}` : null,
      before.authorisedRepresentative !== after.authorisedRepresentative ? (after.authorisedRepresentative ? "now an authorised representative" : "no longer an authorised representative") : null,
    ].filter(Boolean);
    await saveMember(m);
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "team.member_updated", targetType: "member", targetId: m.id, detail: changes.join("; ") || "details updated" });
    revalidatePath("/employer", "layout");
    return undefined;
  });
}

export async function removeMember(memberId: string): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireSensitive("team:manage");
    const team = await loadTeam(ctx.org.id);
    const m = team.members.find((x) => x.id === memberId);
    if (!m) throw new UserFacingError("Member not found.");
    assertCanManage(ctx, team, m);
    if (m.role === "owner" && ownersOf(team).length === 1) throw new UserFacingError("You can't remove the only owner.");
    if (m.userId === ctx.user.id) throw new UserFacingError("You can't remove yourself. Ask another administrator.");
    await deleteMember(ctx.org.id, m.id);
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "team.member_removed", targetType: "member", targetId: m.id });
    revalidatePath("/employer/team");
    return undefined;
  });
}

// ---------------------------------------------------------------------------
// Accepting an invitation (/join/[token])
// ---------------------------------------------------------------------------

async function loadInvitation(token: string) {
  const id = verifyToken(INVITE_PURPOSE, token);
  const inv = id ? await getPendingInvitation(id) : null;
  if (!inv) throw new UserFacingError("This invitation link is invalid, expired or has already been used.");
  return inv;
}

async function addMembership(inv: OrgInvitation, userId: string) {
  if (dataMode() !== "demo") {
    await acceptInvitationMembership(inv, userId, {
      orgId: inv.orgId,
      userId,
      role: inv.role,
      title: inv.title ?? "",
      assignedJobIds: inv.assignedJobIds ?? [],
      permissionSetId: inv.role === "owner" ? undefined : inv.permissionSetId,
      locations: inv.locations ?? "all",
      authorisedRepresentative: inv.role === "owner" || !!inv.authorisedRepresentative,
      phone: inv.phone,
      legalName: inv.legalName,
    });
    audit({ orgId: inv.orgId, actorId: userId, action: "team.invitation_accepted", targetType: "invitation", targetId: inv.id });
    return;
  }
  const state = db();
  const stored = state.orgInvitations.find((i) => i.id === inv.id)!;
  if (!state.members.some((m) => m.orgId === inv.orgId && m.userId === userId)) {
    const now = new Date().toISOString();
    state.members.push({
      id: newId("mem"),
      orgId: inv.orgId,
      userId,
      role: inv.role,
      title: inv.title ?? "",
      assignedJobIds: inv.assignedJobIds ?? [],
      joinedAt: now,
      permissionSetId: inv.role === "owner" ? undefined : inv.permissionSetId,
      locations: inv.locations ?? "all",
      authorisedRepresentative: inv.role === "owner" || !!inv.authorisedRepresentative,
      phone: inv.phone,
      legalName: inv.legalName,
      passcodeHash: inv.passcodeHash,
      passcodeUpdatedAt: inv.passcodeHash ? now : undefined,
    });
  }
  stored.status = "accepted";
  stored.passcodeHash = undefined;
  audit({ orgId: inv.orgId, actorId: userId, action: "team.invitation_accepted", targetType: "invitation", targetId: inv.id });
  commit();
}

export async function acceptInvitation(token: string): Promise<ActionResult> {
  const res = await run(async () => {
    const inv = await loadInvitation(token);
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in first.");
    if (session.user.email.toLowerCase() !== inv.email.toLowerCase()) throw new UserFacingError(`This invitation was sent to ${inv.email}. Sign in with that email address.`);
    await addMembership(inv, session.user.id);
    await startSession(session.user.id, inv.orgId, { keepAuthTime: true });
    return undefined;
  });
  if (res.ok) redirect("/employer/dashboard");
  return res;
}

/** Joins with the Google/Apple account the person just signed in with. Its verified email must be the invited one. */
export async function joinWithOAuth(token: string, input: { name: string }): Promise<ActionResult> {
  const res = await run(async () => {
    const inv = await loadInvitation(token);
    if (dataMode() !== "demo") throw new UserFacingError("Create your account with the invited email first, then open this invitation link again to join.");
    const v = z.object({ name: z.string().trim().min(2, "Enter your full name.").max(80) }).parse(input);
    const pending = await readPendingSignup();
    if (!pending) throw new UserFacingError("Your Google or Apple sign-in has expired. Continue with it again.");
    if (pending.email !== inv.email) throw new UserFacingError(`This invitation was sent to ${inv.email}. Continue with the account that uses that email.`);
    const state = db();
    if (state.users.some((u) => u.email.toLowerCase() === inv.email)) throw new UserFacingError("An account with this email already exists. Sign in to accept.");
    const now = new Date();
    const user = { id: newId("usr"), email: inv.email, name: v.name, createdAt: now.toISOString(), isDemo: false };
    state.users.push(user);
    linkIdentity(state, user, pending, now);
    await addMembership(inv, user.id);
    await clearPendingSignup();
    await startSession(user.id, inv.orgId);
    return undefined;
  });
  if (res.ok) redirect("/employer/dashboard");
  return res;
}

export async function joinWithNewAccount(token: string, input: { name: string; password: string }): Promise<ActionResult> {
  const res = await run(async () => {
    const inv = await loadInvitation(token);
    if (dataMode() !== "demo") throw new UserFacingError("Create your account with the invited email first, then open this invitation link again to join.");
    const v = z.object({ name: z.string().trim().min(2, "Enter your full name.").max(80), password: z.string().min(10, "Use at least 10 characters.").max(200) }).parse(input);
    const state = db();
    if (state.users.some((u) => u.email.toLowerCase() === inv.email)) throw new UserFacingError("An account with this email already exists. Sign in to accept.");
    const user = { id: newId("usr"), email: inv.email, name: v.name, createdAt: new Date().toISOString(), isDemo: false };
    state.users.push(user);
    state.credentials.push({ userId: user.id, passwordHash: hashPassword(v.password) });
    await addMembership(inv, user.id);
    await startSession(user.id, inv.orgId);
    return undefined;
  });
  if (res.ok) redirect("/employer/dashboard");
  return res;
}
