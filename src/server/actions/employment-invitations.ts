"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCandidate, requireEmployer } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";
import { isDiscoverableBy } from "@/server/queries/marketplace";
import { notify } from "@/server/services/audit";
import { findOpenEmployment, seedOnboarding, wf, workforceAudit } from "@/server/services/workforce";
import type { EmploymentInvitation, Employee } from "@/lib/domain/workforce";

const now = () => new Date().toISOString();

const sendSchema = z.object({
  candidateId: z.string().min(1),
  jobId: z.string().optional(),
  roleTitle: z.string().trim().min(2).max(120),
  message: z.string().trim().max(1000).default(""),
  /** Omit or null = invitation does not expire. */
  expiresInDays: z.number().int().min(1).max(60).nullable().optional(),
});

/**
 * Employer invites a candidate to JOIN the company. This is not an
 * invite-to-apply and grants nothing by itself: only the candidate's
 * explicit acceptance of a still-valid invitation creates an employment.
 */
export async function sendEmploymentInvitation(input: z.infer<typeof sendSchema>): Promise<ActionResult<{ invitationId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer();
    const parsed = sendSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the invitation details.");
    const state = wf(db());
    const candidate = state.candidates.find((c) => c.id === parsed.data.candidateId);
    if (!candidate) throw new UserFacingError("Candidate not found.");
    const isApplicant = state.applications.some((a) => a.orgId === ctx.org.id && a.candidateId === candidate.id);
    const canInvite = ctx.can("marketplace:invite") || (isApplicant && ctx.can("applications:view"));
    if (!canInvite) throw new UserFacingError("Your role cannot send company invitations. An owner, admin or recruiter can send this.");
    if (!isApplicant && !isDiscoverableBy(candidate, ctx.org.id)) {
      throw new UserFacingError("You can only invite candidates who have applied to your organisation or chosen to be discoverable by it.");
    }
    state.employmentInvitations ??= [];
    // Expire stale pending invitations before the duplicate check.
    for (const inv of state.employmentInvitations) {
      if (inv.orgId === ctx.org.id && inv.candidateId === candidate.id && inv.status === "pending" && inv.expiresAt && inv.expiresAt <= now()) {
        inv.status = "expired";
      }
    }
    const pending = state.employmentInvitations.find((i) => i.orgId === ctx.org.id && i.candidateId === candidate.id && i.status === "pending");
    if (pending) throw new UserFacingError("This candidate already has a pending invitation from your company. Withdraw it before sending another.");
    const existingEmployee = findOpenEmployment(state, ctx.org.id, {
      candidateId: candidate.id,
      userId: candidate.userId,
      email: candidate.email,
    });
    if (existingEmployee) throw new UserFacingError(`${candidate.fullName} is already on your team (${existingEmployee.status}). See People for their record.`);
    const job = parsed.data.jobId ? state.jobs.find((j) => j.id === parsed.data.jobId && j.orgId === ctx.org.id) : undefined;
    if (parsed.data.jobId && !job) throw new UserFacingError("That job does not belong to your organisation.");
    const days = parsed.data.expiresInDays;
    const inv: EmploymentInvitation = {
      id: newId("einv"),
      orgId: ctx.org.id,
      candidateId: candidate.id,
      jobId: job?.id,
      roleTitle: parsed.data.roleTitle,
      message: parsed.data.message,
      status: "pending",
      sentBy: ctx.user.id,
      createdAt: now(),
      expiresAt: days ? new Date(Date.now() + days * 86_400_000).toISOString() : undefined,
      version: 1,
    };
    state.employmentInvitations.unshift(inv);
    if (candidate.userId) {
      notify({
        userId: candidate.userId,
        kind: "invitation",
        section: "job_search",
        title: `${ctx.org.name} invited you to join their team`,
        body: `${inv.roleTitle} — review and respond when you're ready. Nothing changes unless you accept.`,
        href: "/candidate/messages?view=hiring",
      });
    }
    workforceAudit(ctx.org.id, ctx.user.id, "employment_invitation.sent", inv.id, `${candidate.fullName} · ${inv.roleTitle}`);
    commit();
    revalidatePath("/candidate/messages");
    revalidatePath("/candidate/invitations");
    return { invitationId: inv.id };
  });
}

export async function withdrawEmploymentInvitation(invitationId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer();
    const state = wf(db());
    const inv = (state.employmentInvitations ?? []).find((i) => i.id === invitationId && i.orgId === ctx.org.id);
    if (!inv) throw new UserFacingError("Invitation not found in this organisation.");
    if (inv.status !== "pending") throw new UserFacingError(`This invitation is already ${inv.status}.`);
    inv.status = "withdrawn";
    inv.respondedAt = now();
    inv.version++;
    const candidate = state.candidates.find((c) => c.id === inv.candidateId);
    if (candidate?.userId) notify({ userId: candidate.userId, kind: "status_change", title: `${ctx.org.name} withdrew their invitation`, body: "This doesn't affect your job search or other invitations.", href: "/candidate/messages?view=hiring" });
    workforceAudit(ctx.org.id, ctx.user.id, "employment_invitation.withdrawn", inv.id, inv.roleTitle);
    commit();
    revalidatePath("/candidate/messages");
    revalidatePath("/candidate/invitations");
  });
}

/**
 * Candidate accepts or declines. Acceptance is validated against the CURRENT
 * record (status + expiry) and is idempotent: exactly one employment is ever
 * created per invitation, in onboarding state — roster activation and payroll
 * readiness remain separate employer steps.
 */
export async function respondEmploymentInvitation(invitationId: string, accept: boolean): Promise<ActionResult<{ employmentId?: string }>> {
  return run(async () => {
    const { candidate, user } = await requireCandidate();
    const state = wf(db());
    state.employmentInvitations ??= [];
    const inv = state.employmentInvitations.find((i) => i.id === invitationId && i.candidateId === candidate.id);
    if (!inv) throw new UserFacingError("Invitation not found.");
    if (inv.status === "accepted" && inv.employmentId) return { employmentId: inv.employmentId }; // idempotent retry
    if (inv.status !== "pending") throw new UserFacingError(`This invitation is ${inv.status} and can no longer be answered.`);
    if (inv.expiresAt && inv.expiresAt <= now()) {
      inv.status = "expired";
      inv.version++;
      commit();
      throw new UserFacingError("This invitation has expired. The employer can send a new one.");
    }
    const org = state.organisations.find((o) => o.id === inv.orgId);
    inv.respondedAt = now();
    inv.version++;
    if (!accept) {
      inv.status = "declined";
      notify({
        userId: inv.sentBy,
        kind: "status_change",
        section: "workplace",
        title: `${candidate.fullName} declined your invitation`,
        body: `${inv.roleTitle} at ${org?.name ?? "your company"}. Their job search is unaffected.`,
        href: "/employer/employees",
      });
      workforceAudit(inv.orgId, user.id, "employment_invitation.declined", inv.id, inv.roleTitle);
      commit();
      revalidatePath("/candidate/messages");
      revalidatePath("/candidate/invitations");
      return {};
    }
    // Accept: reuse an existing employment for this person at the org
    // (offer, manual add by email, or prior invite) — never a duplicate card.
    let employee =
      (state.employees ?? []).find((e) => e.sourceInvitationId === inv.id) ??
      findOpenEmployment(state, inv.orgId, {
        candidateId: candidate.id,
        userId: candidate.userId ?? user.id,
        email: candidate.email,
      });
    if (employee) {
      employee.candidateId ??= candidate.id;
      employee.userId ??= candidate.userId ?? user.id;
      employee.sourceInvitationId ??= inv.id;
      if (!employee.availability && candidate.availability) {
        employee.availability = JSON.parse(JSON.stringify(candidate.availability)) as Employee["availability"];
      }
      employee.updatedAt = now();
      employee.version++;
    } else {
      const job = inv.jobId ? state.jobs.find((j) => j.id === inv.jobId) : undefined;
      const created: Employee = {
        id: newId("emp"), orgId: inv.orgId, userId: candidate.userId ?? user.id, candidateId: candidate.id, sourceInvitationId: inv.id,
        fullName: candidate.fullName, email: candidate.email,
        workplaceIds: org?.workplaces?.[0] ? [org.workplaces[0].id] : [],
        roleTitle: inv.roleTitle,
        skills: [...candidate.skills], qualifications: candidate.qualifications.map((q) => ({ ...q })),
        employmentTypes: job?.employmentTypes?.length ? [...job.employmentTypes] : candidate.preferences.employmentTypes.length ? [...candidate.preferences.employmentTypes] : ["casual"],
        startDate: job?.startDate ?? new Date().toISOString().slice(0, 10),
        status: "onboarding",
        availability: candidate.availability ? JSON.parse(JSON.stringify(candidate.availability)) as Employee["availability"] : undefined,
        leave: [], version: 1, createdAt: now(), updatedAt: now(),
      };
      state.employees!.unshift(created);
      seedOnboarding(state, created, "created from accepted employment invitation");
      employee = created;
    }
    if (!employee) throw new UserFacingError("Could not create or find employment for this invitation.");
    inv.status = "accepted";
    inv.employmentId = employee.id;
    notify({
      userId: inv.sentBy,
      kind: "employment",
      section: "workplace",
      title: `${candidate.fullName} accepted your invitation`,
      body: `${inv.roleTitle} — they're now in People as a new starter (onboarding). Roster activation is still a separate step.`,
      href: "/employer/employees",
      actionRequired: true,
    });
    workforceAudit(inv.orgId, user.id, "employment_invitation.accepted", inv.id, `employment ${employee.id}`);
    commit();
    revalidatePath("/candidate/messages");
    revalidatePath("/candidate/invitations");
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/employees");
    return { employmentId: employee.id };
  });
}
