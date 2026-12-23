import "server-only";
import { EMPLOYMENT_TYPE_LABELS } from "@/lib/domain/labels";
import type { EmploymentInvitation } from "@/lib/domain/workforce";
import type { DemoState } from "@/server/demo/state";

/** Pending invitations past their expiry read as expired everywhere. No expiry date means they stay pending until answered or withdrawn. */
export function effectiveInvitationStatus(inv: EmploymentInvitation, atIso = new Date().toISOString()): EmploymentInvitation["status"] {
  return inv.status === "pending" && !!inv.expiresAt && inv.expiresAt <= atIso ? "expired" : inv.status;
}

export function invitationsOf(state: DemoState): EmploymentInvitation[] {
  state.employmentInvitations ??= [];
  return state.employmentInvitations;
}

/** The employer's current invitation to this candidate (pending first, then most recent), for status display. */
export function existingInvitationFor(
  state: DemoState,
  orgId: string,
  candidateId: string,
  workplaceId?: string,
): EmploymentInvitation | undefined {
  const list = invitationsOf(state).filter((i) => {
    if (i.orgId !== orgId || i.candidateId !== candidateId) return false;
    if (!workplaceId) return true;
    return !i.workplaceId || i.workplaceId === workplaceId;
  });
  return list.find((i) => effectiveInvitationStatus(i) === "pending") ?? list.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

/** Display props for the candidate's invitation cards. */
export function candidateInvitationProps(state: DemoState, candidateId: string) {
  return invitationsForCandidate(state, candidateId).map((inv) => {
    const org = state.organisations.find((o) => o.id === inv.orgId);
    const job = inv.jobId ? state.jobs.find((j) => j.id === inv.jobId) : undefined;
    return {
      id: inv.id,
      companyName: org?.name ?? "Company",
      roleTitle: inv.roleTitle,
      jobTitle: job?.title,
      employmentTypesLabel: job ? job.employmentTypes.map((t) => EMPLOYMENT_TYPE_LABELS[t] ?? t).join(", ") : undefined,
      message: inv.message,
      createdAtLabel: inv.createdAt.slice(0, 10),
      expiresAtLabel: inv.expiresAt ? inv.expiresAt.slice(0, 10) : undefined,
      status: effectiveInvitationStatus(inv),
    };
  });
}

/** All invitations addressed to a candidate, newest first. */
export function invitationsForCandidate(state: DemoState, candidateId: string): EmploymentInvitation[] {
  return invitationsOf(state)
    .filter((i) => i.candidateId === candidateId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
