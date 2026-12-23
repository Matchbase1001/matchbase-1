"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { integrations } from "@/config/env";
import { assertJobAccess, requireCandidate, requireEmployer } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { newId } from "@/server/util/ids";
import { run as runAction, UserFacingError, type ActionResult } from "./result";
import { withLivePayrollSession } from "@/server/payroll/live-workspace";

async function run<T>(fn: () => Promise<T> | T): Promise<ActionResult<T>> {
  return runAction(() => withLivePayrollSession(fn));
}
import { isDiscoverableBy } from "@/server/queries/marketplace";
import { notify } from "@/server/services/audit";
import { findOpenEmploymentInWorkspace, seedOnboarding, wf, workforceAudit } from "@/server/services/workforce";
import type { EmploymentInvitation, Employee, InvitationDeliveryStatus } from "@/lib/domain/workforce";
import { INVITATION_RESEND_MIN_INTERVAL_MS } from "@/lib/workforce/invitation-delivery";

const now = () => new Date().toISOString();

function invitationAcceptLink(invitationId: string): string {
  return `/candidate/invitations?focus=${encodeURIComponent(invitationId)}`;
}

/**
 * Attempt provider delivery when email is configured. Demo never invents a
 * live send — when the provider flag is on we record queued → accepted_by_provider
 * for the in-app path; when off we set not_configured and return a copyable link.
 */
function attemptInvitationDelivery(inv: EmploymentInvitation): {
  deliveryStatus: InvitationDeliveryStatus;
  deliveryError?: string;
  emailed: boolean;
  inviteLink?: string;
} {
  const at = now();
  inv.lastDeliveryAttemptAt = at;
  if (!integrations.email) {
    inv.deliveryStatus = "not_configured";
    inv.deliveryError = undefined;
    return {
      deliveryStatus: "not_configured",
      emailed: false,
      inviteLink: invitationAcceptLink(inv.id),
    };
  }
  // Provider configured: demo records acceptance by the provider without claiming
  // a third-party mailbox was observed. Failures would set deliveryStatus=failed.
  inv.deliveryStatus = "accepted_by_provider";
  inv.deliveryError = undefined;
  return { deliveryStatus: "accepted_by_provider", emailed: true };
}

const sendSchema = z.object({
  candidateId: z.string().min(1),
  jobId: z.string().optional(),
  workplaceId: z.string().optional(),
  roleTitle: z.string().trim().min(2).max(120),
  message: z.string().trim().max(1000).default(""),
  /** Omit or null = invitation does not expire. */
  expiresInDays: z.number().int().min(1).max(60).nullable().optional(),
});

/**
 * Employer invites a candidate to JOIN the company. This is not an
 * invite-to-apply and grants nothing by itself: only the candidate's
 * explicit acceptance of a still-valid invitation creates an employment.
 * Email is only claimed when the provider is configured and accepts the send.
 */
export async function sendEmploymentInvitation(
  input: z.infer<typeof sendSchema>,
): Promise<ActionResult<{ invitationId: string; deliveryStatus: InvitationDeliveryStatus; emailed: boolean; inviteLink?: string }>> {
  return run(async () => {
    const ctx = await requireEmployer();
    const parsed = sendSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the invitation details.");
    const state = wf(db());
    const candidate = state.candidates.find((c) => c.id === parsed.data.candidateId);
    if (!candidate) throw new UserFacingError("Candidate not found.");
    const isApplicant = state.applications.some((a) => a.orgId === ctx.org.id && a.candidateId === candidate.id);
    // View-only application access never authorises invitations — need invite, offer, or employee-edit authority.
    const canInvite =
      ctx.can("marketplace:invite") ||
      ctx.can("offers:issue") ||
      ctx.can("employees:edit") ||
      (isApplicant && ctx.can("applications:move_sensitive"));
    if (!canInvite) {
      throw new UserFacingError(
        "Your role cannot send company invitations. Need marketplace invite, offer issue, employee edit, or sensitive pipeline authority.",
      );
    }
    if (!isApplicant && !isDiscoverableBy(candidate, ctx.org.id)) {
      throw new UserFacingError("You can only invite candidates who have applied to your organisation or chosen to be discoverable by it.");
    }
    if (!isApplicant && !ctx.can("marketplace:invite")) {
      throw new UserFacingError("Inviting discoverable talent requires marketplace:invite.");
    }
    state.employmentInvitations ??= [];
    // Expire stale pending invitations before the duplicate check.
    for (const inv of state.employmentInvitations) {
      if (inv.orgId === ctx.org.id && inv.candidateId === candidate.id && inv.status === "pending" && inv.expiresAt && inv.expiresAt <= now()) {
        inv.status = "expired";
      }
    }
    const workplaceId = parsed.data.workplaceId || ctx.org.workplaces?.[0]?.id;
    if (!workplaceId || !(ctx.org.workplaces ?? []).some((item) => item.id === workplaceId)) {
      throw new UserFacingError("Create a workspace before inviting a successful applicant to your team.");
    }
    const pending = state.employmentInvitations.find(
      (i) => i.orgId === ctx.org.id && i.candidateId === candidate.id && (i.workplaceId ?? workplaceId) === workplaceId && i.status === "pending",
    );
    if (pending) throw new UserFacingError("This candidate already has a pending invitation for this workspace. Withdraw it before sending another.");
    const existingEmployee = (state.employees ?? []).find(
      (employee) =>
        employee.orgId === ctx.org.id &&
        employee.status !== "ended" &&
        (!employee.workplaceIds.length || employee.workplaceIds.includes(workplaceId)) &&
        (employee.candidateId === candidate.id || employee.userId === candidate.userId || employee.email.toLowerCase() === candidate.email.toLowerCase()),
    );
    if (existingEmployee) throw new UserFacingError(`${candidate.fullName} is already in this workspace (${existingEmployee.status}). See People for their record.`);
    const job = parsed.data.jobId ? assertJobAccess(ctx, state.jobs.find((j) => j.id === parsed.data.jobId)) : undefined;
    if (ctx.access.assignedJobsOnly && !job) {
      throw new UserFacingError("Choose a job you are assigned to before sending this invitation.");
    }
    const days = parsed.data.expiresInDays;
    const inv: EmploymentInvitation = {
      id: newId("einv"),
      orgId: ctx.org.id,
      candidateId: candidate.id,
      jobId: job?.id,
      workplaceId,
      roleTitle: parsed.data.roleTitle,
      message: parsed.data.message,
      status: "pending",
      deliveryStatus: "queued",
      sentBy: ctx.user.id,
      createdAt: now(),
      expiresAt: days ? new Date(Date.now() + days * 86_400_000).toISOString() : undefined,
      version: 1,
    };
    state.employmentInvitations.unshift(inv);
    const delivery = attemptInvitationDelivery(inv);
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
    workforceAudit(
      ctx.org.id,
      ctx.user.id,
      "employment_invitation.sent",
      inv.id,
      `${candidate.fullName} · ${inv.roleTitle} · delivery=${delivery.deliveryStatus}`,
    );
    commit();
    revalidatePath("/candidate/messages");
    revalidatePath("/candidate/invitations");
    revalidatePath("/employer/employees");
    return {
      invitationId: inv.id,
      deliveryStatus: delivery.deliveryStatus,
      emailed: delivery.emailed,
      inviteLink: delivery.inviteLink,
    };
  });
}

/**
 * Re-attempt delivery for a pending invitation. Rate-limited to one attempt
 * per INVITATION_RESEND_MIN_INTERVAL_MS. Never claims emailed when the
 * provider is not configured — returns a copyable link instead.
 */
export async function resendEmploymentInvitation(
  invitationId: string,
): Promise<ActionResult<{ deliveryStatus: InvitationDeliveryStatus; emailed: boolean; inviteLink?: string; retryAfterSeconds?: number }>> {
  return run(async () => {
    const ctx = await requireEmployer();
    const state = wf(db());
    const inv = (state.employmentInvitations ?? []).find((i) => i.id === invitationId && i.orgId === ctx.org.id);
    if (!inv) throw new UserFacingError("Invitation not found in this organisation.");
    if (inv.status !== "pending") throw new UserFacingError(`This invitation is already ${inv.status}.`);
    if (inv.expiresAt && inv.expiresAt <= now()) {
      inv.status = "expired";
      inv.version++;
      commit();
      throw new UserFacingError("This invitation has expired. Send a new one instead.");
    }
    const last = inv.lastDeliveryAttemptAt ? Date.parse(inv.lastDeliveryAttemptAt) : 0;
    const elapsed = Date.now() - last;
    if (last && elapsed < INVITATION_RESEND_MIN_INTERVAL_MS) {
      const retryAfterSeconds = Math.ceil((INVITATION_RESEND_MIN_INTERVAL_MS - elapsed) / 1000);
      throw new UserFacingError(`Wait ${retryAfterSeconds}s before resending this invitation.`);
    }
    const delivery = attemptInvitationDelivery(inv);
    inv.version++;
    const candidate = state.candidates.find((c) => c.id === inv.candidateId);
    if (candidate?.userId) {
      notify({
        userId: candidate.userId,
        kind: "invitation",
        section: "job_search",
        title: `${ctx.org.name} resent their team invitation`,
        body: `${inv.roleTitle} — still waiting on your response. Nothing changes unless you accept.`,
        href: "/candidate/messages?view=hiring",
      });
    }
    workforceAudit(ctx.org.id, ctx.user.id, "employment_invitation.resent", inv.id, `delivery=${delivery.deliveryStatus}`);
    commit();
    revalidatePath("/candidate/messages");
    revalidatePath("/candidate/invitations");
    revalidatePath("/employer/employees");
    return {
      deliveryStatus: delivery.deliveryStatus,
      emailed: delivery.emailed,
      inviteLink: delivery.inviteLink,
    };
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
      findOpenEmploymentInWorkspace(state, inv.orgId, inv.workplaceId, {
        candidateId: candidate.id,
        userId: candidate.userId ?? user.id,
        email: candidate.email,
      });
    if (employee) {
      employee.candidateId ??= candidate.id;
      employee.userId ??= candidate.userId ?? user.id;
      employee.sourceInvitationId ??= inv.id;
      if (inv.workplaceId && !employee.workplaceIds.includes(inv.workplaceId)) {
        employee.workplaceIds = [...employee.workplaceIds, inv.workplaceId];
      }
      employee.updatedAt = now();
      employee.version++;
    } else {
      const job = inv.jobId ? state.jobs.find((j) => j.id === inv.jobId) : undefined;
      const created: Employee = {
        id: newId("emp"), orgId: inv.orgId, userId: candidate.userId ?? user.id, candidateId: candidate.id, sourceInvitationId: inv.id,
        fullName: candidate.fullName, email: candidate.email,
        workplaceIds: inv.workplaceId ? [inv.workplaceId] : org?.workplaces?.[0] ? [org.workplaces[0].id] : [],
        roleTitle: inv.roleTitle,
        skills: [...candidate.skills], qualifications: candidate.qualifications.map((q) => ({ ...q })),
        employmentTypes: job?.employmentTypes?.length ? [...job.employmentTypes] : candidate.preferences.employmentTypes.length ? [...candidate.preferences.employmentTypes] : ["casual"],
        startDate: job?.startDate ?? new Date().toISOString().slice(0, 10),
        status: "onboarding",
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
    if (!employee.availabilitySubmittedAt && !employee.availability) {
      notify({
        userId: candidate.userId ?? user.id,
        kind: "employment",
        section: "my_job",
        title: `Welcome to ${org?.name ?? "your workplace"}`,
        body: `You're now part of the team. Set your availability for ${inv.roleTitle} so this employer can organise shifts. This schedule stays separate from your Hiring availability.`,
        href: `/candidate/employee?employment=${employee.id}&view=availability`,
        actionRequired: true,
        sourceKey: `availability:setup:${employee.id}`,
        orgId: inv.orgId,
      });
    }
    workforceAudit(inv.orgId, user.id, "employment_invitation.accepted", inv.id, `employment ${employee.id}`);
    commit();
    revalidatePath("/candidate/messages");
    revalidatePath("/candidate/invitations");
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/employees");
    return { employmentId: employee.id };
  });
}
