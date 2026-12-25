"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import type { Employee } from "@/lib/domain/workforce";
import { ACTIVE_WORKPLACE_COOKIE } from "@/lib/workforce/workplace-selection";
import { getSessionUser, requireEmployer } from "@/server/auth/session";
import { dataMode, getHiringRepo, getWorkforceRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { seedOnboarding, wf } from "@/server/services/workforce";
import {
  effectiveWorkspaceInviteStatus,
  getWorkspaceInviteByToken,
  saveWorkspaceInvite,
} from "@/server/services/workspace-invites";
import { newId } from "@/server/util/ids";
import { newWorkspaceInviteToken } from "@/lib/workforce/workspace-invite-token";
import { loadManageWorkspace } from "@/server/queries/manage-workspace";
import { ensurePreviewDemoOverlay, persistPreviewDemoOverlay } from "@/server/demo/preview-overlay";
import { run, UserFacingError, type ActionResult } from "./result";

const ACCEPT_COOKIE = "mf-workspace-invite-accept";
const DECLINE_COOKIE = "mf-workspace-invite-decline";
const now = () => new Date().toISOString();

const createSchema = z.object({
  workplaceId: z.string().min(1),
  roleTitle: z.string().trim().min(2).max(120).default("Team member"),
  message: z.string().trim().max(1000).default(""),
});

export async function createWorkspaceInviteLink(
  input: z.infer<typeof createSchema>,
): Promise<ActionResult<{ token: string; path: string }>> {
  return run(async () => {
    await ensurePreviewDemoOverlay();
    const ctx = await requireEmployer();
    if (!ctx.can("employees:edit") && !ctx.can("marketplace:invite") && !ctx.can("offers:issue")) {
      throw new UserFacingError("Your role cannot invite people into this workspace.");
    }
    const parsed = createSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the invite details.");
    const manage = await loadManageWorkspace(ctx.org);
    const workplace =
      (ctx.org.workplaces ?? []).find((item) => item.id === parsed.data.workplaceId) ??
      manage.workplace ??
      ctx.org.workplaces?.[0];
    if (!workplace) throw new UserFacingError("Create a workspace before inviting people to your team.");
    if (dataMode() === "demo") {
      try {
        await persistPreviewDemoOverlay(db());
      } catch {
        throw new UserFacingError("Could not save the invite link. Try again.");
      }
    }

    const createdAt = now();
    let token = newWorkspaceInviteToken();
    while (await getWorkspaceInviteByToken(token)) token = newWorkspaceInviteToken();
    const invite = {
      id: newId("winv"),
      orgId: ctx.org.id,
      workplaceId: workplace.id,
      token,
      roleTitle: parsed.data.roleTitle,
      message: parsed.data.message,
      status: "pending" as const,
      sentBy: ctx.user.id,
      createdAt,
      version: 1,
      orgName: ctx.org.name,
      workplaceLabel: workplace.label,
    };
    await saveWorkspaceInvite(invite);
    revalidatePath("/employer/employees");
    return { token: invite.token, path: `/teams/join/${invite.token}` };
  });
}

export async function markWorkspaceInviteAccepted(token: string): Promise<ActionResult> {
  return run(async () => {
    const invite = await getWorkspaceInviteByToken(token);
    if (!invite) throw new UserFacingError("This invitation isn't valid.");
    const status = effectiveWorkspaceInviteStatus(invite);
    if (status === "joined") throw new UserFacingError("This invitation has already been used.");
    if (status === "declined" || status === "withdrawn" || status === "expired") {
      throw new UserFacingError(`This invitation is ${status}.`);
    }
    const session = await getSessionUser();
    invite.acceptedAt = now();
    invite.acceptedUserId = session?.user.id;
    invite.version++;
    await saveWorkspaceInvite(invite);
    const jar = await cookies();
    jar.set(ACCEPT_COOKIE, token, { path: "/", maxAge: 60 * 60 * 24, sameSite: "lax", httpOnly: true });
    jar.delete(DECLINE_COOKIE);
    return undefined;
  });
}

export async function declineWorkspaceInvite(token: string): Promise<ActionResult> {
  return run(async () => {
    const invite = await getWorkspaceInviteByToken(token);
    if (!invite) throw new UserFacingError("This invitation isn't valid.");
    const status = effectiveWorkspaceInviteStatus(invite);
    if (status === "joined") throw new UserFacingError("This invitation has already been used.");
    if (status !== "pending" && status !== "accepted") throw new UserFacingError(`This invitation is ${status}.`);
    const jar = await cookies();
    jar.set(DECLINE_COOKIE, token, { path: "/", maxAge: 60 * 60 * 24, sameSite: "lax", httpOnly: true });
    jar.delete(ACCEPT_COOKIE);
    return undefined;
  });
}

export async function joinWorkspaceInvite(token: string): Promise<ActionResult<{ employmentId: string }>> {
  return run(async () => {
    await ensurePreviewDemoOverlay();
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Create an account or sign in before joining.");
    const invite = await getWorkspaceInviteByToken(token);
    if (!invite) throw new UserFacingError("This invitation isn't valid.");
    const status = effectiveWorkspaceInviteStatus(invite);
    if (status === "joined") throw new UserFacingError("This invitation has already been used.");
    if (status !== "pending" && status !== "accepted") throw new UserFacingError(`This invitation is ${status}.`);

    const jar = await cookies();
    const acceptedHere = jar.get(ACCEPT_COOKIE)?.value === token;
    if (!acceptedHere) throw new UserFacingError("Accept the invitation before joining.");

    const candidate =
      session.user.candidateId
        ? await getHiringRepo().getCandidate(session.user.candidateId)
        : await getHiringRepo().getCandidateByUserId(session.user.id);

    const employment = await createWorkspaceEmployment({
      orgId: invite.orgId,
      workplaceId: invite.workplaceId,
      userId: session.user.id,
      candidateId: candidate?.id ?? session.user.candidateId,
      fullName: candidate?.fullName ?? session.user.name,
      email: candidate?.email ?? session.user.email,
      roleTitle: invite.roleTitle,
      sourceInvitationId: invite.id,
    });

    invite.status = "joined";
    invite.joinedAt = now();
    invite.acceptedAt ??= now();
    invite.acceptedUserId = session.user.id;
    invite.employmentId = employment.id;
    invite.version++;
    await saveWorkspaceInvite(invite);
    if (dataMode() === "demo") {
      try {
        await persistPreviewDemoOverlay(db());
      } catch {
        throw new UserFacingError("Could not finish joining this workspace. Try again.");
      }
    }
    jar.delete(ACCEPT_COOKIE);
    jar.delete(DECLINE_COOKIE);
    jar.set(ACTIVE_WORKPLACE_COOKIE, employment.id, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true });
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/employees");
    return { employmentId: employment.id };
  });
}

export async function workspaceInviteAcceptedCookie(token: string): Promise<boolean> {
  const jar = await cookies();
  return jar.get(ACCEPT_COOKIE)?.value === token;
}

export async function workspaceInviteDeclinedCookie(token: string): Promise<boolean> {
  const jar = await cookies();
  return jar.get(DECLINE_COOKIE)?.value === token;
}

async function createWorkspaceEmployment(input: {
  orgId: string;
  workplaceId: string;
  userId: string;
  candidateId?: string;
  fullName: string;
  email: string;
  roleTitle: string;
  sourceInvitationId: string;
}): Promise<Employee> {
  if (dataMode() === "demo") {
    const state = wf(db());
    const existing = (state.employees ?? []).find(
      (employee) =>
        employee.orgId === input.orgId &&
        employee.status !== "ended" &&
        employee.workplaceIds.includes(input.workplaceId) &&
        (employee.userId === input.userId || (input.candidateId && employee.candidateId === input.candidateId) || employee.email.toLowerCase() === input.email.toLowerCase()),
    );
    if (existing) {
      // A person added earlier (e.g. by CSV import) without a login: attach this login so their shifts show in the app.
      if (!existing.userId) {
        existing.userId = input.userId;
        existing.candidateId ??= input.candidateId;
        existing.updatedAt = now();
        const { commit } = await import("@/server/demo/store");
        commit();
      }
      return existing;
    }
    const created: Employee = {
      id: newId("emp"),
      orgId: input.orgId,
      userId: input.userId,
      candidateId: input.candidateId,
      sourceInvitationId: input.sourceInvitationId,
      fullName: input.fullName,
      email: input.email,
      workplaceIds: [input.workplaceId],
      roleTitle: input.roleTitle,
      skills: [],
      qualifications: [],
      employmentTypes: ["casual"],
      startDate: now().slice(0, 10),
      status: "onboarding",
      leave: [],
      version: 1,
      createdAt: now(),
      updatedAt: now(),
    };
    state.employees ??= [];
    state.employees.unshift(created);
    seedOnboarding(state, created, "created from workspace invite");
    const { commit } = await import("@/server/demo/store");
    commit();
    return created;
  }

  // The person joining isn't a member of this organisation yet, so their own database access can't
  // read or add its team. The invite token and the Accept step were checked before this point.
  const { createSupabaseWorkforceRepo } = await import("@/server/db/supabase-workforce-repo");
  const repo = createSupabaseWorkforceRepo({ useServiceRole: true });
  const employees = await repo.listEmployees(input.orgId);
  const existing = employees.find(
    (employee) =>
      employee.status !== "ended" &&
      employee.workplaceIds.includes(input.workplaceId) &&
      (employee.userId === input.userId || (input.candidateId && employee.candidateId === input.candidateId) || employee.email.toLowerCase() === input.email.toLowerCase()),
  );
  if (existing) {
    if (!existing.userId) {
      return repo.upsertEmployee({ ...existing, userId: input.userId, candidateId: existing.candidateId ?? input.candidateId, updatedAt: now() }, { expectedVersion: existing.version });
    }
    return existing;
  }
  const created: Employee = {
    id: newId("emp"),
    orgId: input.orgId,
    userId: input.userId,
    candidateId: input.candidateId,
    sourceInvitationId: input.sourceInvitationId,
    fullName: input.fullName,
    email: input.email,
    workplaceIds: [input.workplaceId],
    roleTitle: input.roleTitle,
    skills: [],
    qualifications: [],
    employmentTypes: ["casual"],
    startDate: now().slice(0, 10),
    status: "onboarding",
    leave: [],
    version: 1,
    createdAt: now(),
    updatedAt: now(),
  };
  await repo.upsertEmployee(created);
  const at = now();
  for (const [kind, label] of [
    ["identity_contact", "Legal identity and contact details"],
    ["emergency_contact", "Emergency contact"],
    ["work_rights", "Work-rights evidence"],
    ["credentials", "Role-required credentials"],
    ["employment_terms", "Employment terms confirmed"],
    ["payroll_setup", "Payroll setup: tax, bank and super (through Xero)"],
  ] as const) {
    await repo.upsertOnboardingTask({
      id: newId("tsk"),
      orgId: created.orgId,
      employeeId: created.id,
      kind,
      label,
      status: "not_started",
      provenance: "created from workspace invite",
      updatedAt: at,
    });
  }
  await repo.upsertPayrollProfile({
    id: newId("ppr"),
    orgId: created.orgId,
    employeeId: created.id,
    taxDeclarationStatus: "missing",
    bankStatus: "missing",
    superStatus: "missing",
    updatedAt: at,
    version: 1,
  });
  return created;
}
