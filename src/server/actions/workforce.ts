"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertJobAccess, getSessionUser, requireCandidate, requireEmployer } from "@/server/auth/session";
import { requireUnlocked } from "@/server/auth/passcode";
import { commit } from "@/server/demo/store";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";
import { contentHash, internalOptions, outbox, queueGapAlerts, readinessFor, shiftGaps, wf, workforceAudit } from "@/server/services/workforce";
import { buildRosterDraft } from "@/lib/workforce/roster-builder";
import { notify } from "@/server/services/audit";
import { calculatePay, SYNTHETIC_RULE_PACK, UnsupportedPayrollCase } from "@/lib/payroll/calc";
import { buildCoverPlans, type PlannerPerson } from "@/lib/workforce/planner";
import { strictDatedCoverage } from "@/lib/workforce/coverage";
import { zonedParts } from "@/lib/workforce/intervals";
import { generateAba } from "@/lib/payroll/aba";
import { createJob } from "./jobs";
import { emptyJobDetails } from "@/lib/jobs/details";
import type { Contract, Employee, Offer, RecruitmentRequest, ShiftDemand, Timesheet } from "@/lib/domain/workforce";

const now = () => new Date().toISOString();
const findShift = (orgId: string, id: string) => wf().shiftDemands!.find((s) => s.id === id && s.orgId === orgId);
const findEmployee = (orgId: string, id: string) => wf().employees!.find((e) => e.id === id && e.orgId === orgId);

// ---------------------------------------------------------------- roster
export async function createShift(input: { workplaceId: string; workplaceLabel: string; roleTitle: string; date: string; startMinutes: number; endMinutes: number; requiredHeadcount: number; requiredSkills: string[] }): Promise<ActionResult<{ shiftId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    const { zonedTimeToUtc } = await import("@/lib/workforce/intervals");
    const startsAt = zonedTimeToUtc(input.date, input.startMinutes, ctx.org.settings.timezone || "Australia/Sydney").toISOString();
    const endsAt = zonedTimeToUtc(input.date, input.endMinutes, ctx.org.settings.timezone || "Australia/Sydney").toISOString();
    if (new Date(endsAt) <= new Date(startsAt)) throw new UserFacingError("Shift end must be after start (use the next day's date handling for overnight shifts).");
    const shift: ShiftDemand = {
      id: newId("shf"), orgId: ctx.org.id, workplaceId: input.workplaceId || "wp_main", workplaceLabel: input.workplaceLabel || ctx.org.name,
      roleTitle: input.roleTitle, requiredSkills: input.requiredSkills, preferredSkills: [], requiredQualifications: [],
      startsAt, endsAt, timezone: ctx.org.settings.timezone || "Australia/Sydney", requiredHeadcount: Math.max(1, input.requiredHeadcount),
      breaks: [], status: "draft", revision: 1, createdBy: ctx.user.id, createdAt: now(), updatedAt: now(),
    };
    wf().shiftDemands!.unshift(shift);
    workforceAudit(ctx.org.id, ctx.user.id, "roster.shift_created", shift.id, `${shift.roleTitle} ${shift.startsAt}`);
    commit();
    revalidatePath("/employer/roster");
    return { shiftId: shift.id };
  });
}

export async function setShiftStatus(shiftId: string, status: "published" | "cancelled"): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer(status === "published" ? "roster:publish" : "roster:edit");
    const shift = findShift(ctx.org.id, shiftId);
    if (!shift) throw new UserFacingError("Shift not found.");
    shift.status = status;
    shift.revision++;
    shift.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, `roster.shift_${status}`, shift.id, `revision ${shift.revision}`);
    if (status === "published") queueGapAlerts(wf(), ctx.org.id);
    commit();
    revalidatePath("/employer/roster");
  });
}

/** Preview a draft roster for a date window. Persists nothing. */
export async function previewRosterDraft(fromDate: string, toDate: string) {
  return run(async () => {
    const ctx = await requireEmployer("roster:view");
    const state = wf();
    const demands = (state.shiftDemands ?? []).filter((d) => d.orgId === ctx.org.id && d.startsAt.slice(0, 10) >= fromDate && d.startsAt.slice(0, 10) <= toDate);
    const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id);
    return buildRosterDraft({ demands, employees, assignments: state.shiftAssignments ?? [] });
  });
}

/** Apply a draft roster as PROPOSALS (idempotent). Confirmation stays a separate step per assignment. */
export async function applyRosterDraft(fromDate: string, toDate: string): Promise<ActionResult<{ proposed: number; uncoveredShifts: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    const state = wf();
    const demands = (state.shiftDemands ?? []).filter((d) => d.orgId === ctx.org.id && d.startsAt.slice(0, 10) >= fromDate && d.startsAt.slice(0, 10) <= toDate);
    const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id);
    const result = buildRosterDraft({ demands, employees, assignments: state.shiftAssignments ?? [] });
    let proposed = 0;
    for (const p of result.proposals) {
      const exists = (state.shiftAssignments ?? []).some((a) => a.shiftId === p.shiftId && a.employeeId === p.employeeId && a.status !== "declined" && a.status !== "withdrawn");
      if (exists) continue;
      state.shiftAssignments!.unshift({ id: newId("asn"), orgId: ctx.org.id, shiftId: p.shiftId, employeeId: p.employeeId, startsAt: p.startsAt, endsAt: p.endsAt, status: "proposed", version: 1, createdAt: now(), updatedAt: now() });
      proposed++;
    }
    workforceAudit(ctx.org.id, ctx.user.id, "roster.draft_applied", `${fromDate}..${toDate}`, `${proposed} proposals, ${result.uncovered.length} shifts still uncovered`);
    queueGapAlerts(state, ctx.org.id);
    commit();
    revalidatePath("/employer/roster");
    return { proposed, uncoveredShifts: result.uncovered.length };
  });
}

/**
 * Propose internal cover. Only the employee's ACTUAL covered interval is
 * proposed; unknown/unverified eligibility can never be proposed as confirmed
 * coverage. The proposal counts for nothing until the employee accepts AND a
 * manager confirms (confirmAssignment).
 */
export async function assignInternal(shiftId: string, employeeId: string, expectedShiftRevision?: number): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    const state = wf();
    const shift = findShift(ctx.org.id, shiftId);
    const employee = findEmployee(ctx.org.id, employeeId);
    if (!shift || !employee) throw new UserFacingError("Shift or employee not found in this organisation.");
    if (expectedShiftRevision !== undefined && shift.revision !== expectedShiftRevision) throw new UserFacingError("This shift changed while you were reviewing it. Reload before proposing.");
    const option = internalOptions(state, shift).find((o) => o.employeeId === employeeId);
    if (!option || option.status === "unavailable" || option.status === "unverified" || option.status === "needs_confirmation") {
      throw new UserFacingError(`Cannot propose cover yet (${option?.status.replaceAll("_", " ") ?? "unknown"}): ${option?.reasons.join("; ") || "eligibility is not confirmed"}. Unknown availability never counts as coverage.`);
    }
    if (!option.coverage.coveredIntervals.length) throw new UserFacingError("This person covers no part of the shift.");
    if ((state.shiftAssignments ?? []).some((a) => a.shiftId === shiftId && a.employeeId === employeeId && a.status !== "declined" && a.status !== "withdrawn")) throw new UserFacingError("A live proposal or assignment already exists for this person and shift.");
    const gaps = shiftGaps(state, ctx.org.id).find((g) => g.shift.id === shiftId)?.gaps ?? [];
    if (!gaps.length) throw new UserFacingError("This shift is already fully covered by confirmed assignments.");
    const interval = option.coverage.coveredIntervals[0]!;
    state.shiftAssignments!.unshift({ id: newId("asn"), orgId: ctx.org.id, shiftId, employeeId, startsAt: interval.startsAt, endsAt: interval.endsAt, status: "proposed", version: 1, createdAt: now(), updatedAt: now() });
    workforceAudit(ctx.org.id, ctx.user.id, "roster.cover_proposed", shift.id, `${employee.fullName} (${option.status}) ${interval.startsAt}–${interval.endsAt}`);
    commit();
    revalidatePath("/employer/roster");
    revalidatePath("/candidate/employee");
  });
}

/** Employee accepts or declines their own proposed shift. */
export async function respondAssignment(assignmentId: string, accept: boolean): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    // Employee authorisation comes from the EMPLOYMENT record, not an
    // applicant/candidate record. Imported employees with no candidate
    // profile can use the work portal; application identity stays separate.
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    const a = state.shiftAssignments!.find((x) => x.id === assignmentId);
    if (!a) throw new UserFacingError("Shift proposal not found.");
    const employee = state.employees!.find((e) => e.id === a.employeeId);
    const candidateId = session.user.candidateId;
    if (!employee || (employee.userId !== session.user.id && (!candidateId || employee.candidateId !== candidateId))) throw new UserFacingError("This proposal is not yours.");
    if (a.status !== "proposed") throw new UserFacingError("This proposal can no longer be changed.");
    a.status = accept ? "accepted" : "declined";
    a.version++;
    a.updatedAt = now();
    workforceAudit(a.orgId, session.user.id, accept ? "roster.cover_accepted" : "roster.cover_declined", a.id, `${a.startsAt}–${a.endsAt}`);
    commit();
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/roster");
  });
}

/**
 * Manager confirmation. Revalidates eligibility, status, revision and
 * remaining demand at confirmation time; persists only the accepted interval.
 */
export async function confirmAssignment(assignmentId: string, expectedVersion: number): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    const state = wf();
    const a = state.shiftAssignments!.find((x) => x.id === assignmentId && x.orgId === ctx.org.id);
    if (!a) throw new UserFacingError("Assignment not found in this organisation.");
    if (a.version !== expectedVersion) throw new UserFacingError("This proposal changed since you reviewed it. Reload before confirming.");
    if (a.status !== "accepted") throw new UserFacingError("The employee has not accepted this proposal, so it cannot be confirmed.");
    const shift = findShift(ctx.org.id, a.shiftId);
    const employee = findEmployee(ctx.org.id, a.employeeId);
    if (!shift || !employee) throw new UserFacingError("Shift or employee not found.");
    const option = internalOptions(state, shift).find((o) => o.employeeId === employee.id);
    if (!option || (option.status !== "eligible_full" && option.status !== "eligible_partial")) {
      throw new UserFacingError(`This can no longer be confirmed (${option?.status.replaceAll("_", " ") ?? "unknown"}): ${option?.reasons.join("; ") ?? ""}`);
    }
    const stillCovers = option.coverage.coveredIntervals.some((i) => i.startsAt <= a.startsAt && i.endsAt >= a.endsAt);
    if (!stillCovers) throw new UserFacingError("The accepted time is no longer inside this person's confirmed availability.");
    const gaps = shiftGaps(state, ctx.org.id).find((g) => g.shift.id === shift.id)?.gaps ?? [];
    if (!gaps.some((g) => g.startsAt < a.endsAt && a.startsAt < g.endsAt)) throw new UserFacingError("This shift no longer needs this cover — it is already filled by confirmed assignments.");
    a.status = "confirmed";
    a.version++;
    a.updatedAt = now();
    shift.revision++;
    shift.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, "roster.cover_confirmed", shift.id, `${employee.fullName} ${a.startsAt}–${a.endsAt}`);
    queueGapAlerts(state, ctx.org.id);
    commit();
    revalidatePath("/employer/roster");
  });
}

// ---------------------------------------------------------------- requests
export async function createRecruitmentRequest(shiftId: string, justification: string): Promise<ActionResult<{ requestId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("requests:submit");
    const state = wf();
    const shift = findShift(ctx.org.id, shiftId);
    if (!shift) throw new UserFacingError("Shift not found.");
    const gap = shiftGaps(state, ctx.org.id).find((g) => g.shift.id === shiftId);
    // Capture ALL current gap intervals, not just the first segment. Headcount
    // is the peak simultaneous shortfall; the intervals carry the detail.
    const allGaps = gap?.gaps ?? [];
    if (!allGaps.length) throw new UserFacingError("This shift is already covered by confirmed assignments — no recruitment request is needed.");
    const missing = Math.max(...allGaps.map((g) => g.missing));
    const options = internalOptions(state, shift);
    const idempotencyKey = `req_${shift.id}_r${shift.revision}`;
    const existing = state.recruitmentRequests!.find((r) => r.orgId === ctx.org.id && r.idempotencyKey === idempotencyKey && r.status !== "cancelled" && r.status !== "rejected");
    if (existing) return { requestId: existing.id };
    const req: RecruitmentRequest = {
      id: newId("rrq"), orgId: ctx.org.id, gapShiftIds: [shift.id], workplaceId: shift.workplaceId, workplaceLabel: shift.workplaceLabel,
      roleTitle: shift.roleTitle, startsAt: shift.startsAt, endsAt: shift.endsAt, timezone: shift.timezone, requiredHeadcount: missing,
      gapIntervals: allGaps,
      employmentTypes: ["part_time", "casual"], intendedStartDate: shift.startsAt.slice(0, 10), internalReviewSummary: options.map((o) => `${o.name}: ${o.status}`).join("; ") || "No internal employees reviewed",
      justification: justification || "Internal cover insufficient for the remaining gap.", status: "submitted", submittedBy: ctx.user.id,
      idempotencyKey, revisions: [{ at: now(), by: ctx.user.id, note: "Submitted" }], version: 1, createdAt: now(), updatedAt: now(),
    };
    state.recruitmentRequests!.unshift(req);
    workforceAudit(ctx.org.id, ctx.user.id, "request.submitted", req.id, `${req.roleTitle} ×${req.requiredHeadcount}`);
    outbox(ctx.org.id, "request.submitted", `Recruitment request for ${req.roleTitle} needs approval. Email delivery is not configured.`);
    commit();
    revalidatePath("/employer/requests");
    return { requestId: req.id };
  });
}

export async function decideRecruitmentRequest(requestId: string, approve: boolean, sameApproverException = false): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("requests:approve");
    const state = wf();
    const req = state.recruitmentRequests!.find((r) => r.id === requestId && r.orgId === ctx.org.id);
    if (!req) throw new UserFacingError("Request not found.");
    if (req.status !== "submitted") throw new UserFacingError("Only a submitted request can be decided.");
    if (approve && req.submittedBy === ctx.user.id && !(ctx.access.isOwner && sameApproverException)) {
      throw new UserFacingError("A different approver must approve this request. Account owners may use the audited owner exception.");
    }
    // Recheck live need before approval.
    if (approve) {
      const stillNeeded = req.gapShiftIds.some((id) => (shiftGaps(state, ctx.org.id).find((g) => g.shift.id === id)?.gaps.length ?? 0) > 0);
      if (!stillNeeded) throw new UserFacingError("This gap is now covered internally. Close the request instead of approving it.");
    }
    req.status = approve ? "approved" : "rejected";
    req.approvedBy = ctx.user.id;
    if (approve && req.submittedBy === ctx.user.id) req.sameApproverException = true;
    req.revisions.push({ at: now(), by: ctx.user.id, note: approve ? (req.sameApproverException ? "Approved (owner exception)" : "Approved") : "Rejected" });
    req.version++;
    req.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, approve ? "request.approved" : "request.rejected", req.id, req.sameApproverException ? "owner exception used" : "");
    commit();
    revalidatePath("/employer/requests");
  });
}

export async function convertRequestToJob(requestId: string): Promise<ActionResult<{ jobId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("jobs:create");
    const state = wf();
    const req = state.recruitmentRequests!.find((r) => r.id === requestId && r.orgId === ctx.org.id);
    if (!req) throw new UserFacingError("Request not found.");
    if (req.jobId) return { jobId: req.jobId }; // retry-safe: never create a second job
    if (req.status !== "approved" && req.status !== "recruiting") throw new UserFacingError("Approve the request before creating a job.");
    // Recheck the need is still live before creating anything.
    const stillNeeded = req.gapShiftIds.some((id) => (shiftGaps(state, ctx.org.id).find((g) => g.shift.id === id)?.gaps.length ?? 0) > 0);
    if (!stillNeeded) throw new UserFacingError("This gap is now covered by confirmed assignments. Close the request instead of creating a job.");
    // Locality is resolved from the verified workplace against the AU locality
    // list — never guessed from the label. No match = honest error, not a city.
    const { searchLocalities, localityLabel } = await import("@/lib/geo/au-localities");
    const match = searchLocalities(req.workplaceLabel)[0];
    if (!match) throw new UserFacingError(`Could not resolve “${req.workplaceLabel}” to an Australian suburb/postcode. Fix the workplace location before creating a job.`);
    const details = { ...emptyJobDetails(), title: req.roleTitle, industry: state.jobs.find((j) => j.orgId === ctx.org.id)?.industry ?? "Retail", employmentTypes: req.employmentTypes, positions: req.requiredHeadcount, description: `Cover needed at ${req.workplaceLabel} from ${req.startsAt.slice(0, 10)}. Created from an approved roster recruitment request.`, locationLabel: localityLabel(match), city: match.suburb, startDate: req.intendedStartDate };
    const res = await createJob(details, [], true);
    // A fallback draft is NOT active recruiting: it stays unpublished until an
    // explicit authorised publish, and the request records that plainly.
    const fallback = res.ok ? res : await createJob(details, [], false);
    if (!fallback.ok) throw new UserFacingError(fallback.error);
    req.jobId = fallback.data!.jobId;
    const job = state.jobs.find((j) => j.id === req.jobId);
    req.status = job?.status === "draft" ? "approved" : "recruiting";
    if (job?.status === "draft") req.revisions.push({ at: now(), by: ctx.user.id, note: "Draft job created (unpublished). Publishing is a separate authorised step — this is not active recruiting yet." });
    req.version++;
    req.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, "request.converted_to_job", req.id, `job ${req.jobId}`);
    commit();
    revalidatePath("/employer/requests");
    return { jobId: req.jobId };
  });
}

// ---------------------------------------------------------------- offers & contracts
export async function issueOffer(applicationId: string, payRateCents: number, startDate: string): Promise<ActionResult<{ offerId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("offers:issue");
    const state = wf();
    const app = state.applications.find((a) => a.id === applicationId && a.orgId === ctx.org.id);
    if (!app) throw new UserFacingError("Application not found.");
    assertJobAccess(ctx, state.jobs.find((j) => j.id === app.jobId));
    const job = state.jobs.find((j) => j.id === app.jobId)!;
    const revision = Math.max(0, ...state.offers!.filter((o) => o.applicationId === applicationId).map((o) => o.revision)) + 1;
    for (const o of state.offers!.filter((o) => o.applicationId === applicationId && o.status === "issued")) o.status = "withdrawn";
    const offer: Offer = {
      id: newId("ofr"), orgId: ctx.org.id, applicationId, jobId: job.id, revision, status: "issued", roleTitle: job.title,
      workplaceLabel: job.location.label, employmentTypes: job.employmentTypes, startDate: startDate || job.startDate?.slice(0, 10) || now().slice(0, 10),
      hoursPerWeek: job.weeklyHours.max, payRateCents: payRateCents || undefined, expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      issuedBy: ctx.user.id, createdAt: now(), updatedAt: now(),
    };
    state.offers!.unshift(offer);
    const candidate = state.candidates.find((c) => c.id === app.candidateId);
    if (candidate?.userId) notify({ userId: candidate.userId, kind: "status_change", title: `Offer: ${job.title}`, body: "Review and respond to the current offer revision.", href: "/candidate/employee" });
    workforceAudit(ctx.org.id, ctx.user.id, "offer.issued", offer.id, `revision ${revision}`);
    commit();
    revalidatePath(`/employer/jobs/${job.id}/applications`);
    return { offerId: offer.id };
  });
}

export async function respondOffer(offerId: string, revision: number, accept: boolean): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const { candidate } = await requireCandidate();
    const state = wf();
    const offer = state.offers!.find((o) => o.id === offerId);
    if (!offer) throw new UserFacingError("Offer not found.");
    const app = state.applications.find((a) => a.id === offer.applicationId && a.candidateId === candidate.id);
    if (!app) throw new UserFacingError("This offer is not yours to respond to.");
    if (offer.revision !== revision) throw new UserFacingError("This offer revision has been superseded. Review the current revision.");
    if (offer.status !== "issued") throw new UserFacingError("This offer is no longer open.");
    if (new Date(offer.expiresAt) < new Date()) { offer.status = "expired"; commit(); throw new UserFacingError("This offer has expired."); }
    offer.status = accept ? "accepted" : "declined";
    offer.respondedAt = now();
    offer.updatedAt = now();
    workforceAudit(offer.orgId, candidate.userId ?? candidate.id, accept ? "offer.accepted" : "offer.declined", offer.id, `revision ${revision}`);
    commit();
    revalidatePath("/candidate/employee");
  });
}

export async function issueContract(offerId: string): Promise<ActionResult<{ contractId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("contracts:issue");
    const state = wf();
    const offer = state.offers!.find((o) => o.id === offerId && o.orgId === ctx.org.id);
    if (!offer) throw new UserFacingError("Offer not found.");
    if (offer.status !== "accepted") throw new UserFacingError("The candidate must accept the current offer before a contract is issued. Superseded, withdrawn, expired or unaccepted offers cannot produce a contract.");
    const existing = state.contracts!.find((c) => c.offerId === offerId && c.offerRevision === offer.revision && c.status !== "revoked");
    if (existing) return { contractId: existing.id };
    const content = [
      `DRAFT CONTRACT (synthetic demo template — not legal advice, not reviewed for live use)`,
      `Employer: ${ctx.org.legalName ?? ctx.org.name}`,
      `Role: ${offer.roleTitle} at ${offer.workplaceLabel}`,
      `Employment: ${offer.employmentTypes.join(", ")} · Start: ${offer.startDate} · Hours/week: ${offer.hoursPerWeek}`,
      offer.payRateCents ? `Indicative pay: $${(offer.payRateCents / 100).toFixed(2)}/hour (synthetic)` : "Pay: as per offer discussion (synthetic demo)",
      `Offer revision: ${offer.revision}`,
    ].join("\n");
    const contract: Contract = {
      id: newId("ctr"), orgId: ctx.org.id, offerId: offer.id, offerRevision: offer.revision, templateId: "synthetic_demo_v1", templateVersion: 1,
      templateStatus: "drafted", legalEntity: ctx.org.legalName ?? ctx.org.name, content, contentHash: contentHash(content), status: "issued", signatures: [], createdAt: now(), updatedAt: now(),
    };
    state.contracts!.unshift(contract);
    workforceAudit(ctx.org.id, ctx.user.id, "contract.issued", contract.id, `hash ${contract.contentHash.slice(0, 12)}…`);
    commit();
    return { contractId: contract.id };
  });
}

export async function signContract(contractId: string, typedName: string, consent: boolean): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const { candidate, user } = await requireCandidate();
    const state = wf();
    const contract = state.contracts!.find((c) => c.id === contractId);
    if (!contract) throw new UserFacingError("Contract not found.");
    const offer = state.offers!.find((o) => o.id === contract.offerId);
    const app = offer && state.applications.find((a) => a.id === offer.applicationId && a.candidateId === candidate.id);
    if (!offer || !app) throw new UserFacingError("This contract is not yours to sign.");
    if (!consent) throw new UserFacingError("Electronic-signing consent is required.");
    if (!typedName.trim()) throw new UserFacingError("Type your full name to sign (synthetic demo signing).");
    if (contract.status !== "issued") throw new UserFacingError("This contract version is no longer open for signing.");
    // Offer currency is rechecked from the live offer at signing time: a
    // superseded/withdrawn/expired/unaccepted offer kills the contract.
    if (offer.status !== "accepted") throw new UserFacingError("The offer behind this contract is no longer accepted. Ask your employer for a fresh contract.");
    if (offer.revision !== contract.offerRevision) throw new UserFacingError("The offer has been revised since this contract was issued. Ask your employer to reissue against the current revision.");
    if (new Date(offer.expiresAt) < new Date()) throw new UserFacingError("The offer behind this contract has expired.");
    if (contentHash(contract.content) !== contract.contentHash) throw new UserFacingError("Contract content does not match its recorded hash. Signing is blocked.");
    contract.signatures.push({ signerName: typedName.trim(), signerRole: "employee", consent: true, signedAt: now(), contentHash: contract.contentHash, synthetic: true });
    contract.status = "signed";
    contract.updatedAt = now();
    workforceAudit(contract.orgId, user.id, "contract.signed_synthetic", contract.id, `hash ${contract.contentHash.slice(0, 12)}…`);
    commit();
    revalidatePath("/candidate/employee");
  });
}

// ---------------------------------------------------------------- onboarding & activation
const TASK_DEFS = [
  ["identity_contact", "Legal identity and contact details"], ["emergency_contact", "Emergency contact"], ["work_rights", "Work-rights evidence"],
  ["credentials", "Role-required credentials"], ["employment_terms", "Employment terms confirmed"], ["payroll_setup", "Payroll setup (status only in demo)"],
] as const;

export async function startOnboarding(offerId: string): Promise<ActionResult<{ employeeId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("employees:view");
    const state = wf();
    const offer = state.offers!.find((o) => o.id === offerId && o.orgId === ctx.org.id);
    if (!offer) throw new UserFacingError("Offer not found.");
    if (offer.status !== "accepted") throw new UserFacingError("The candidate must accept the current offer before onboarding starts.");
    const existing = state.employees!.find((e) => e.sourceOfferId === offer.id);
    if (existing) return { employeeId: existing.id }; // idempotent: one employee per offer
    const app = state.applications.find((a) => a.id === offer.applicationId);
    const candidate = app && state.candidates.find((c) => c.id === app.candidateId);
    const employee: Employee = {
      id: newId("emp"), orgId: ctx.org.id, userId: candidate?.userId, candidateId: candidate?.id, sourceOfferId: offer.id, sourceApplicationId: offer.applicationId,
      fullName: candidate?.fullName ?? "New employee", email: candidate?.email ?? "", workplaceIds: [], roleTitle: offer.roleTitle,
      skills: candidate?.skills ?? [], qualifications: candidate?.qualifications ?? [], employmentTypes: offer.employmentTypes,
      startDate: offer.startDate, hourlyRateCents: offer.payRateCents, status: "onboarding", leave: [], version: 1, createdAt: now(), updatedAt: now(),
    };
    state.employees!.unshift(employee);
    for (const [kind, label] of TASK_DEFS) state.onboardingTasks!.push({ id: newId("tsk"), orgId: ctx.org.id, employeeId: employee.id, kind, label, status: "not_started", provenance: "created from accepted offer", updatedAt: now() });
    state.payrollProfiles!.push({ id: newId("ppr"), orgId: ctx.org.id, employeeId: employee.id, taxDeclarationStatus: "missing", bankStatus: "missing", superStatus: "missing", updatedAt: now(), version: 1 });
    const contract = state.contracts!.find((c) => c.offerId === offer.id && c.status === "signed");
    if (contract) contract.employeeId = employee.id;
    workforceAudit(ctx.org.id, ctx.user.id, "employee.created_from_offer", employee.id, offer.id);
    commit();
    revalidatePath("/employer/employees");
    return { employeeId: employee.id };
  });
}

export async function setOnboardingTask(taskId: string, status: "submitted" | "reviewed" | "needs_changes" | "blocked"): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    const task = state.onboardingTasks!.find((t) => t.id === taskId);
    if (!task) throw new UserFacingError("Task not found.");
    if (status === "submitted") {
      const employee = state.employees!.find((e) => e.id === task.employeeId);
      if (!employee || employee.userId !== session.user.id) throw new UserFacingError("Only the employee can submit this task.");
    } else {
      const ctx = await requireEmployer("onboarding:review");
      if (task.orgId !== ctx.org.id) throw new UserFacingError("Task not found in this organisation.");
      // Review requires submitted evidence. There is no mark-everything-reviewed shortcut.
      if (task.status !== "submitted") throw new UserFacingError("Only submitted evidence can be reviewed. Ask the employee to submit first.");
    }
    task.status = status;
    task.updatedAt = now();
    commit();
    revalidatePath("/employer/employees");
    revalidatePath("/candidate/employee");
  });
}

/** Status-only synthetic payroll setup. Raw TFN/bank/super numbers are rejected by design (no fields accept them). */
export async function markSyntheticPayrollSetup(employeeId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("payroll:manage_data");
    await requireUnlocked(ctx);
    const state = wf();
    const profile = state.payrollProfiles!.find((p) => p.employeeId === employeeId && p.orgId === ctx.org.id);
    if (!profile) throw new UserFacingError("Payroll profile not found.");
    profile.taxDeclarationStatus = "provided_synthetic";
    profile.bankStatus = "provided_synthetic";
    profile.superStatus = "provided_synthetic";
    profile.classification = profile.classification ?? "Synthetic demo classification";
    profile.payScheduleId = profile.payScheduleId ?? state.paySchedules!.find((s) => s.orgId === ctx.org.id)?.id;
    profile.bankMasked = "BSB •••-000 (synthetic)";
    profile.version++;
    profile.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, "payroll.synthetic_setup_marked", employeeId, "status-only; no sensitive numbers stored");
    commit();
    revalidatePath("/employer/payroll");
  });
}

export async function acceptPayrollHandoff(employeeId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("payroll:manage_data");
    await requireUnlocked(ctx);
    const state = wf();
    const employee = findEmployee(ctx.org.id, employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    const readiness = readinessFor(state, employee);
    const existing = state.payrollHandoffs!.find((h) => h.employeeId === employeeId && h.fingerprint === readiness.fingerprint);
    if (!existing) state.payrollHandoffs!.unshift({ id: newId("hnd"), orgId: ctx.org.id, employeeId, fingerprint: readiness.fingerprint, acceptedBy: ctx.user.id, acceptedAt: now() });
    workforceAudit(ctx.org.id, ctx.user.id, "payroll.handoff_accepted", employeeId, readiness.fingerprint.slice(0, 40));
    commit();
    revalidatePath("/employer/payroll");
  });
}

export async function activateEmployee(employeeId: string, allowPayrollBlockers = false): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("onboarding:review");
    const state = wf();
    const employee = findEmployee(ctx.org.id, employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    const readiness = readinessFor(state, employee);
    const hard = readiness.blockers.filter((b) => ["agreement", "dates", "onboarding"].includes(b.code));
    if (hard.length) throw new UserFacingError(`Cannot activate: ${hard.map((b) => b.message).join(" ")}`);
    if (readiness.blockers.length && !allowPayrollBlockers) throw new UserFacingError(`Payroll blockers remain: ${readiness.blockers.map((b) => b.message).join(" ")} Use the audited activation-with-payroll-blockers policy if appropriate.`);
    employee.status = "active";
    employee.version++;
    employee.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, "employee.activated", employee.id, readiness.blockers.length ? `activated with payroll blockers under policy: ${readiness.blockers.map((b) => b.code).join(",")}` : "no blockers");
    commit();
    revalidatePath("/employer/employees");
  });
}

// ---------------------------------------------------------------- timesheets & pay runs
const timesheetInputSchema = z.object({
  employeeId: z.string().min(1).optional(),
  startsAt: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid start time."),
  endsAt: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid end time."),
  unpaidBreakMinutes: z.coerce.number().int().min(0).max(720).optional(),
  breaks: z.array(z.object({
    startsAt: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid break start."),
    endsAt: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid break end."),
    paid: z.boolean().default(false),
  })).max(8).optional(),
}).superRefine((v, ctx) => {
  const start = new Date(v.startsAt).getTime(), end = new Date(v.endsAt).getTime();
  if (end <= start) ctx.addIssue({ code: "custom", message: "Timesheet end must be after start.", path: ["endsAt"] });
  if (end - start > 24 * 3600_000) ctx.addIssue({ code: "custom", message: "Timesheet cannot exceed 24 hours.", path: ["endsAt"] });
  for (const b of v.breaks ?? []) {
    if (new Date(b.endsAt) <= new Date(b.startsAt)) ctx.addIssue({ code: "custom", message: "Break end must be after break start.", path: ["breaks"] });
    if (new Date(b.startsAt).getTime() < start || new Date(b.endsAt).getTime() > end) ctx.addIssue({ code: "custom", message: "Breaks must sit inside the shift.", path: ["breaks"] });
  }
});

export async function createTimesheet(input: { employeeId?: string; startsAt: string; endsAt: string; unpaidBreakMinutes?: number; breaks?: { startsAt: string; endsAt: string; paid?: boolean }[]; correctsTimesheetId?: string }): Promise<ActionResult<{ timesheetId: string }>> {
  return run(async () => {
    const parsed = timesheetInputSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the timesheet details.");
    const v = parsed.data;
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    const employee = v.employeeId ? state.employees!.find((e) => e.id === v.employeeId) : state.employees!.find((e) => e.userId === session.user.id);
    if (!employee) throw new UserFacingError("Employee record not found.");
    const isSelf = employee.userId === session.user.id;
    if (!isSelf) {
      // Dedicated permission + organisation scope: a manager in org A can
      // never create or mutate org B time.
      const ctx = await requireEmployer("timesheets:create");
      if (employee.orgId !== ctx.org.id) throw new UserFacingError("That employee belongs to a different organisation.");
    }
    const startMs = new Date(v.startsAt).getTime(), endMs = new Date(v.endsAt).getTime();
    const breakMinutes = (v.breaks ?? []).filter((b) => !b.paid).reduce((a, b) => a + (new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60_000, 0);
    const unpaid = breakMinutes > 0 ? breakMinutes : (v.unpaidBreakMinutes ?? 0);
    if (unpaid * 60_000 >= endMs - startMs) throw new UserFacingError("Unpaid break cannot cover the whole shift.");
    // Duplicates are rejected even after payroll consumption. The only path
    // over consumed work is a LINKED correction naming the original entry.
    if (input.correctsTimesheetId) {
      const original = state.timesheets!.find((t) => t.id === input.correctsTimesheetId);
      if (!original || original.employeeId !== employee.id || original.orgId !== employee.orgId) throw new UserFacingError("The entry being corrected was not found for this employee.");
    }
    const overlap = state.timesheets!.some((t) => t.employeeId === employee.id && t.status !== "returned" && t.id !== input.correctsTimesheetId && new Date(t.startsAt).getTime() < endMs && startMs < new Date(t.endsAt).getTime());
    if (overlap) throw new UserFacingError("This overlaps an existing timesheet entry. If the earlier entry is wrong, submit a correction linked to it instead of a new copy of the same work.");
    // Workplace timezone comes from the shift/organisation, never hardcoded.
    const rosterShift = (state.shiftAssignments ?? []).find((a) => a.employeeId === employee.id && a.status === "confirmed" && new Date(a.startsAt).getTime() === startMs);
    const demand = rosterShift ? state.shiftDemands!.find((d) => d.id === rosterShift.shiftId) : undefined;
    const timezone = demand?.timezone ?? state.organisations?.find((o) => o.id === employee.orgId)?.settings?.timezone ?? "Australia/Sydney";
    const ts: Timesheet = {
      id: newId("tsh"), orgId: employee.orgId, employeeId: employee.id, shiftId: rosterShift?.shiftId,
      workplaceLabel: demand?.workplaceLabel ?? employee.roleTitle, roleTitle: employee.roleTitle, timezone,
      startsAt: v.startsAt, endsAt: v.endsAt,
      // Minutes-only input is stored as a total; a break position is never invented.
      breaks: (v.breaks ?? []).map((b) => ({ startsAt: b.startsAt, endsAt: b.endsAt, paid: b.paid })),
      unpaidBreakMinutes: breakMinutes > 0 ? undefined : (v.unpaidBreakMinutes || undefined),
      correctsTimesheetId: input.correctsTimesheetId,
      unrostered: !rosterShift,
      status: "submitted", revision: 1, submittedBy: session.user.id, version: 1, createdAt: now(), updatedAt: now(),
    };
    state.timesheets!.unshift(ts);
    workforceAudit(employee.orgId, session.user.id, "timesheet.submitted", ts.id, `${employee.fullName}${ts.unrostered ? " (unrostered — needs review)" : ""}`);
    commit();
    revalidatePath("/employer/timesheets");
    revalidatePath("/candidate/employee");
    return { timesheetId: ts.id };
  });
}

export async function decideTimesheet(timesheetId: string, approve: boolean, reason = ""): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("timesheets:approve");
    const state = wf();
    const ts = state.timesheets!.find((t) => t.id === timesheetId && t.orgId === ctx.org.id);
    if (!ts) throw new UserFacingError("Timesheet not found.");
    if (ts.submittedBy === ctx.user.id) throw new UserFacingError("You cannot approve your own timesheet.");
    if (ts.status !== "submitted") throw new UserFacingError("Only a submitted timesheet can be decided.");
    ts.status = approve ? "approved" : "returned";
    ts.approvedBy = ctx.user.id;
    if (!approve) ts.returnReason = reason || "Needs correction";
    ts.revision++;
    ts.version++;
    ts.updatedAt = now();
    // A decided timesheet that fed a draft run invalidates that draft.
    if (ts.reservedByPayRunId) {
      const runRec = state.payRuns!.find((p) => p.id === ts.reservedByPayRunId);
      if (runRec && runRec.status === "calculated") runRec.status = "needs_recalculation";
      ts.reservedByPayRunId = undefined;
    }
    workforceAudit(ctx.org.id, ctx.user.id, approve ? "timesheet.approved" : "timesheet.returned", ts.id, ts.returnReason ?? "");
    commit();
    revalidatePath("/employer/timesheets");
  });
}

function releaseRunReservations(state: ReturnType<typeof wf>, runId: string) {
  for (const t of state.timesheets!) if (t.reservedByPayRunId === runId) { t.reservedByPayRunId = undefined; t.updatedAt = now(); }
}

const unpaidMinutes = (t: Timesheet) => t.unpaidBreakMinutes ?? t.breaks.filter((b) => !b.paid).reduce((acc, b) => acc + Math.round((new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60_000), 0);

/**
 * Prepare a draft pay run for ONE selected schedule/period/payday. Inputs are
 * RESERVED, not consumed; cancellation or recalculation releases them. Only
 * finalisation consumes. The calculator is the explicitly synthetic fixture
 * adapter until a reviewed native rule pack exists.
 */
export async function createSyntheticPayRun(input: { payScheduleId?: string; periodStart?: string; periodEnd?: string; payDate?: string; employeeIds?: string[]; replaceRunId?: string } = {}): Promise<ActionResult<{ payRunId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:calculate");
    await requireUnlocked(ctx);
    const state = wf();
    const schedule = input.payScheduleId
      ? state.paySchedules!.find((s) => s.id === input.payScheduleId && s.orgId === ctx.org.id)
      : state.paySchedules!.find((s) => s.orgId === ctx.org.id);
    if (input.payScheduleId && !schedule) throw new UserFacingError("Pay schedule not found in this organisation.");
    const periodStart = input.periodStart ?? now().slice(0, 10);
    const periodEnd = input.periodEnd ?? periodStart;
    const payDate = input.payDate ?? periodEnd;
    const approved = state.timesheets!.filter((t) => {
      if (t.orgId !== ctx.org.id || t.status !== "approved" || t.consumedByPayRunId) return false;
      // A run being recalculated may reclaim its OWN reserved inputs; nobody else's.
      if (t.reservedByPayRunId && t.reservedByPayRunId !== input.replaceRunId) return false;
      if (input.employeeIds?.length && !input.employeeIds.includes(t.employeeId)) return false;
      // Period membership is by the WORK DATE in the timesheet's timezone, never the UTC date.
      const workDate = zonedParts(t.startsAt, t.timezone).date;
      return workDate >= periodStart && workDate <= periodEnd;
    });
    if (!approved.length) throw new UserFacingError("No approved, unreserved timesheets in the selected period. Check the period, schedule and approvals.");
    const byEmployee = new Map<string, typeof approved>();
    for (const t of approved) byEmployee.set(t.employeeId, [...(byEmployee.get(t.employeeId) ?? []), t]);
    const runId = newId("pay");
    const linesByEmployee = [];
    for (const [employeeId, sheets] of byEmployee) {
      const employee = state.employees!.find((e) => e.id === employeeId);
      try {
        const calc = calculatePay(sheets.map((s) => ({ startsAt: s.startsAt, endsAt: s.endsAt, unpaidBreakMinutes: unpaidMinutes(s), timezone: s.timezone })), SYNTHETIC_RULE_PACK, employee?.hourlyRateCents ?? SYNTHETIC_RULE_PACK.baseHourlyCents);
        linesByEmployee.push({ employeeId, lines: calc.lines, grossCents: calc.grossCents, taxCents: calc.taxCents, superCents: calc.superCents, netCents: calc.netCents });
      } catch (e) {
        if (e instanceof UnsupportedPayrollCase) throw new UserFacingError(e.message);
        throw e;
      }
    }
    const totals = linesByEmployee.reduce((a, l) => ({ grossCents: a.grossCents + l.grossCents, taxCents: a.taxCents + l.taxCents, superCents: a.superCents + l.superCents, netCents: a.netCents + l.netCents }), { grossCents: 0, taxCents: 0, superCents: 0, netCents: 0 });
    // Snapshot every calculation-relevant input: a changed rate, classification,
    // rule, profile or timesheet changes the fingerprint and invalidates approval.
    const inputFingerprints: Record<string, string> = {};
    for (const [employeeId] of byEmployee) {
      const emp = state.employees!.find((e) => e.id === employeeId)!;
      inputFingerprints[employeeId] = readinessFor(state, emp).fingerprint;
    }
    state.payRuns!.unshift({
      id: runId, orgId: ctx.org.id, payScheduleId: schedule?.id, periodStartsAt: `${periodStart}T00:00:00.000Z`, periodEndsAt: `${periodEnd}T23:59:59.999Z`, payDate,
      status: "calculated", synthetic: true, rulePackId: SYNTHETIC_RULE_PACK.id, inputSnapshot: approved.map((t) => ({ timesheetId: t.id, revision: t.revision })), inputFingerprints,
      linesByEmployee, totals, createdBy: ctx.user.id, version: 1, createdAt: now(), updatedAt: now(),
    });
    for (const t of approved) { t.reservedByPayRunId = runId; t.updatedAt = now(); }
    workforceAudit(ctx.org.id, ctx.user.id, "payrun.prepared_synthetic", runId, `period ${periodStart}..${periodEnd} net ${totals.netCents} cents (reserved, not consumed)`);
    commit();
    revalidatePath("/employer/payroll");
    return { payRunId: runId };
  });
}

export async function cancelPayRun(payRunId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("payroll:calculate");
    const state = wf();
    const runRec = state.payRuns!.find((p) => p.id === payRunId && p.orgId === ctx.org.id);
    if (!runRec) throw new UserFacingError("Pay run not found.");
    if (runRec.status === "finalised") throw new UserFacingError("A finalised pay run cannot be cancelled; record a reversal or adjustment instead.");
    releaseRunReservations(state, payRunId);
    runRec.status = "cancelled";
    runRec.version++;
    runRec.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, "payrun.cancelled_reservations_released", payRunId, "");
    commit();
    revalidatePath("/employer/payroll");
  });
}

export async function recalculatePayRun(payRunId: string): Promise<ActionResult<{ payRunId: string }>> {
  return run(async () => {
    // Authorise FIRST (permission + sensitive unlock). A failed or expired
    // unlock leaves the original draft and its reservations fully intact.
    const ctx = await requireEmployer("payroll:calculate");
    await requireUnlocked(ctx);
    const state = wf();
    const runRec = state.payRuns!.find((p) => p.id === payRunId && p.orgId === ctx.org.id);
    if (!runRec) throw new UserFacingError("Pay run not found.");
    if (runRec.status === "finalised") throw new UserFacingError("A finalised pay run is immutable. Record a reversal or adjustment instead.");
    const employeeIds = [...new Set(runRec.linesByEmployee.map((l) => l.employeeId))];
    const period = { payScheduleId: runRec.payScheduleId, periodStart: runRec.periodStartsAt.slice(0, 10), periodEnd: runRec.periodEndsAt.slice(0, 10), payDate: runRec.payDate, employeeIds, replaceRunId: payRunId };
    // Prepare and validate the replacement BEFORE releasing/cancelling the
    // original. (Production adapter must wrap this in one DB transaction.)
    const r = await createSyntheticPayRun(period);
    if (!r.ok || !r.data) throw new UserFacingError(r.ok ? "Recalculation failed — the original draft is unchanged." : `${r.error} The original draft is unchanged.`);
    // Replacement succeeded and now holds the reservations: retire the original.
    const st = wf();
    const old = st.payRuns!.find((p) => p.id === payRunId)!;
    releaseRunReservations(st, payRunId); // no-op for transferred inputs; clears stragglers
    old.status = "cancelled";
    old.version++;
    old.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, "payrun.recalculated", payRunId, `replaced by ${r.data.payRunId}`);
    commit();
    return r.data;
  });
}

export async function approvePayRun(payRunId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("payroll:approve");
    await requireUnlocked(ctx);
    const state = wf();
    const runRec = state.payRuns!.find((p) => p.id === payRunId && p.orgId === ctx.org.id);
    if (!runRec) throw new UserFacingError("Pay run not found.");
    if (runRec.createdBy === ctx.user.id) throw new UserFacingError("A different approver must approve this pay run. There is no silent owner bypass.");
    if (runRec.status !== "calculated") throw new UserFacingError("Only a prepared (calculated) draft can be approved and finalised.");
    // Revalidate the locked input snapshot: any changed input invalidates approval.
    for (const snap of runRec.inputSnapshot) {
      const t = state.timesheets!.find((x) => x.id === snap.timesheetId);
      if (!t || t.status !== "approved" || t.revision !== snap.revision || t.reservedByPayRunId !== runRec.id) {
        runRec.status = "needs_recalculation";
        commit();
        throw new UserFacingError("Payroll inputs changed since this run was prepared. Recalculate before approving — stale numbers are never finalised silently.");
      }
    }
    // Rate/classification/rule/profile changes invalidate via fingerprint.
    for (const [employeeId, fp] of Object.entries(runRec.inputFingerprints ?? {})) {
      const emp = state.employees!.find((e) => e.id === employeeId);
      if (!emp || readinessFor(state, emp).fingerprint !== fp) {
        runRec.status = "needs_recalculation";
        commit();
        throw new UserFacingError("Employment terms, rates or payroll profile changed since this run was prepared. Recalculate before approving.");
      }
    }
    runRec.status = "finalised";
    runRec.approvedBy = ctx.user.id;
    runRec.version++;
    runRec.updatedAt = now();
    // Consumption happens only now, at finalisation.
    for (const snap of runRec.inputSnapshot) {
      const t = state.timesheets!.find((x) => x.id === snap.timesheetId);
      if (t) { t.consumedByPayRunId = runRec.id; t.reservedByPayRunId = undefined; t.updatedAt = now(); }
    }
    for (const l of runRec.linesByEmployee) {
      if (!state.payslips!.some((p) => p.payRunId === runRec.id && p.employeeId === l.employeeId)) {
        state.payslips!.push({ id: newId("slp"), orgId: ctx.org.id, payRunId: runRec.id, employeeId: l.employeeId, synthetic: runRec.synthetic, lines: l.lines, grossCents: l.grossCents, taxCents: l.taxCents, superCents: l.superCents, netCents: l.netCents, createdAt: now() });
      }
    }
    workforceAudit(ctx.org.id, ctx.user.id, "payrun.finalised", runRec.id, runRec.synthetic ? "synthetic" : "live");
    commit();
    revalidatePath("/employer/payroll");
  });
}

// ---------------------------------------------------------------- leave & extra hours
const leaveSchema = z.object({
  kind: z.enum(["annual", "sick", "carers", "unpaid", "other"]),
  startsAt: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid start."),
  endsAt: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid end."),
  note: z.string().max(500).optional(),
  reportedAbsence: z.boolean().optional(),
}).superRefine((v, ctx) => { if (new Date(v.endsAt) <= new Date(v.startsAt)) ctx.addIssue({ code: "custom", message: "End must be after start.", path: ["endsAt"] }); });

/** Employee requests leave or reports an unexpected absence for THEIR chosen employment. No balance is invented or promised. */
export async function requestLeave(input: { employmentId?: string; kind: "annual" | "sick" | "carers" | "unpaid" | "other"; startsAt: string; endsAt: string; note?: string; reportedAbsence?: boolean }): Promise<ActionResult<{ leaveId: string }>> {
  return run(async () => {
    const parsed = leaveSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the leave details.");
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    const { resolveEmployment } = await import("@/server/auth/employee");
    const employee = resolveEmployment(state, session.user.id, session.user.candidateId, input.employmentId);
    if (!employee) throw new UserFacingError("Choose which employment this leave belongs to.");
    if (employee.status === "ended") throw new UserFacingError("This employment has ended; new leave cannot be recorded against it.");
    const id = newId("leave");
    employee.leave.push({ id, employeeId: employee.id, kind: parsed.data.kind, startsAt: parsed.data.startsAt, endsAt: parsed.data.endsAt, status: "pending", note: parsed.data.note, reportedAbsence: parsed.data.reportedAbsence ?? (parsed.data.kind === "sick" || parsed.data.kind === "carers") });
    employee.version++;
    employee.updatedAt = now();
    workforceAudit(employee.orgId, session.user.id, parsed.data.reportedAbsence ? "leave.absence_reported" : "leave.requested", id, `${employee.fullName} ${parsed.data.kind} ${parsed.data.startsAt}..${parsed.data.endsAt} (no entitlement balance asserted)`);
    outbox(employee.orgId, "leave.requested", `${employee.fullName} ${parsed.data.reportedAbsence ? "reported an absence" : "requested leave"} (${parsed.data.kind}). Review in People. Medical details are not included.`);
    commit();
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/employees");
    return { leaveId: id };
  });
}

/** Manager decides leave for their own organisation only. Approval feeds coverage and gap alerts; it never fabricates paid entitlement. */
export async function decideLeave(leaveId: string, approve: boolean): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    const state = wf();
    const employee = (state.employees ?? []).find((e) => e.orgId === ctx.org.id && e.leave.some((l) => l.id === leaveId));
    const leave = employee?.leave.find((l) => l.id === leaveId);
    if (!employee || !leave) throw new UserFacingError("Leave record not found in this organisation.");
    if (leave.status !== "pending") throw new UserFacingError("This leave has already been decided.");
    leave.status = approve ? "approved" : "declined";
    leave.decidedBy = ctx.user.id;
    workforceAudit(ctx.org.id, ctx.user.id, approve ? "leave.approved" : "leave.declined", leaveId, employee.fullName);
    if (approve) queueGapAlerts(state, ctx.org.id); // approved absence may open a gap
    commit();
    revalidatePath("/employer/employees");
    revalidatePath("/employer/roster");
  });
}

/** Employee asks for an open shift. Checks eligibility/conflicts; a request alone assigns nothing. */
export async function requestExtraHours(shiftId: string, note = ""): Promise<ActionResult<{ requestId: string }>> {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    const shift = (state.shiftDemands ?? []).find((d) => d.id === shiftId);
    if (!shift) throw new UserFacingError("Shift not found.");
    const { employmentsFor } = await import("@/server/auth/employee");
    const employee = employmentsFor(state, session.user.id, session.user.candidateId).find((e) => e.orgId === shift.orgId);
    if (!employee) throw new UserFacingError("You are not employed by this organisation.");
    if (employee.status !== "active") throw new UserFacingError("Only active employees can request extra hours.");
    state.extraHoursRequests ??= [];
    if (state.extraHoursRequests.some((r) => r.employeeId === employee.id && r.shiftId === shiftId && r.status === "pending")) throw new UserFacingError("You already have a pending request for this shift.");
    const option = internalOptions(state, shift).find((o) => o.employeeId === employee.id);
    if (!option || option.status === "unavailable") throw new UserFacingError(`This shift is not open to you: ${option?.reasons.join("; ") ?? "not eligible"}.`);
    // Requests expire when the shift starts.
    const id = newId("xhr");
    state.extraHoursRequests.unshift({ id, orgId: shift.orgId, employeeId: employee.id, shiftId, status: "pending", note: note.trim() || undefined, createdAt: now(), updatedAt: now() });
    workforceAudit(shift.orgId, session.user.id, "extra_hours.requested", id, `${employee.fullName} → ${shift.roleTitle}`);
    commit();
    revalidatePath("/candidate/employee");
    return { requestId: id };
  });
}

/** Manager decision. Approval prepares an accepted assignment — the manager still confirms it before it counts as cover. */
export async function decideExtraHours(requestId: string, approve: boolean): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    const state = wf();
    state.extraHoursRequests ??= [];
    const req = state.extraHoursRequests.find((r) => r.id === requestId && r.orgId === ctx.org.id);
    if (!req) throw new UserFacingError("Request not found in this organisation.");
    if (req.status !== "pending") throw new UserFacingError("This request has already been decided.");
    const shift = findShift(ctx.org.id, req.shiftId);
    if (shift && new Date(shift.startsAt) < new Date()) { req.status = "expired"; commit(); throw new UserFacingError("This shift has already started; the request has expired."); }
    req.status = approve ? "approved" : "declined";
    req.decidedBy = ctx.user.id;
    req.updatedAt = now();
    if (approve && shift) {
      const option = internalOptions(state, shift).find((o) => o.employeeId === req.employeeId);
      const interval = option?.coverage.coveredIntervals[0];
      if (!interval || option.status === "unavailable") { req.status = "declined"; commit(); throw new UserFacingError("The employee is no longer eligible for this shift, so the request was closed instead."); }
      const exists = (state.shiftAssignments ?? []).some((a) => a.shiftId === shift.id && a.employeeId === req.employeeId && a.status !== "declined" && a.status !== "withdrawn");
      if (!exists) state.shiftAssignments!.unshift({ id: newId("asn"), orgId: ctx.org.id, shiftId: shift.id, employeeId: req.employeeId, startsAt: interval.startsAt, endsAt: interval.endsAt, status: "accepted", version: 1, createdAt: now(), updatedAt: now() });
    }
    workforceAudit(ctx.org.id, ctx.user.id, approve ? "extra_hours.approved" : "extra_hours.declined", requestId, req.employeeId);
    commit();
    revalidatePath("/employer/employees");
    revalidatePath("/employer/roster");
    revalidatePath("/candidate/employee");
  });
}

export async function withdrawExtraHours(requestId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    state.extraHoursRequests ??= [];
    const req = state.extraHoursRequests.find((r) => r.id === requestId);
    const employee = req && (state.employees ?? []).find((e) => e.id === req.employeeId);
    if (!req || !employee || employee.userId !== session.user.id) throw new UserFacingError("Request not found.");
    if (req.status !== "pending") throw new UserFacingError("Only a pending request can be withdrawn.");
    req.status = "withdrawn";
    req.updatedAt = now();
    commit();
    revalidatePath("/candidate/employee");
  });
}

// ---------------------------------------------------------------- Fill these hours (coverage planner)
/**
 * Explainable cover plan for the actual uncovered intervals of one shift:
 * internal staff first, then opted-in candidates, scored on marginal
 * uncovered worker-minutes removed. Deterministic greedy heuristic —
 * disclosed as not globally optimal. Nothing here hires or confirms anyone.
 */
export async function getCoverPlan(shiftId: string): Promise<ActionResult<{ gaps: { startsAt: string; endsAt: string; missing: number }[]; uncoveredWorkerMinutes: number; plan: ReturnType<typeof buildCoverPlans>["best"]; alternatives: ReturnType<typeof buildCoverPlans>["alternatives"] }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:view");
    const state = wf();
    const shift = findShift(ctx.org.id, shiftId);
    if (!shift) throw new UserFacingError("Shift not found.");
    const gapRow = shiftGaps(state, ctx.org.id).find((g) => g.shift.id === shiftId);
    const gaps = gapRow?.gaps ?? [];
    if (!gaps.length) throw new UserFacingError("This shift is already fully covered by confirmed assignments.");
    const people: PlannerPerson[] = internalOptions(state, shift).map((o) => ({
      id: o.employeeId, name: o.name, kind: "internal" as const,
      status: o.status === "eligible_full" ? "eligible_full" : o.status === "eligible_partial" ? "eligible_partial" : o.status === "needs_confirmation" ? "needs_confirmation" : o.status === "unverified" ? "unverified" : "unavailable",
      coveredIntervals: o.coverage.coveredIntervals,
    }));
    // External suggestions go through the SAME marketplace policies as
    // discovery: permission + opt-in/pause/hidden-org/applicant-only, and
    // identity stays redacted (alias) until the proper visibility stage.
    // Availability alone is never eligibility: essential skills/qualifications
    // are checked with known/unknown distinctions.
    if (ctx.can("marketplace:search")) {
      const { isDiscoverableBy, aliasFor } = await import("@/server/queries/marketplace");
      for (const cand of state.candidates) {
        if (!isDiscoverableBy(cand, ctx.org.id)) continue;
        const missingSkill = shift.requiredSkills.some((sk) => !cand.skills.some((x) => x.toLowerCase() === sk.toLowerCase()));
        if (missingSkill) continue; // known essential failure — never suggested as cover
        let unknownQual = false, missingQual = false;
        for (const q of shift.requiredQualifications) {
          const fact = cand.qualifications.find((x) => x.name.toLowerCase() === q.toLowerCase());
          if (!fact) missingQual = true;
          else if (fact.expiresAt && new Date(fact.expiresAt) < new Date(shift.startsAt)) missingQual = true;
          else if (!fact.expiresAt) unknownQual = true;
        }
        if (missingQual) continue;
        const cov = strictDatedCoverage(cand.availability, shift, shift.timezone);
        if (cov.coveredMs <= 0) continue;
        const stale = Date.now() - new Date(cand.availabilityUpdatedAt).getTime() > 14 * 86_400_000;
        const status = unknownQual || stale || cov.status === "needs_confirmation" ? "needs_confirmation" as const : "eligible_partial" as const;
        people.push({
          id: cand.id, name: aliasFor(cand.id), kind: "candidate", status, coveredIntervals: cov.coveredIntervals,
          preferenceFit: `Availability updated ${cand.availabilityUpdatedAt.slice(0, 10)}${stale ? " (stale — needs fresh confirmation)" : ""}${unknownQual ? " · qualification currency unknown" : ""}`,
        });
      }
    }
    const { best, alternatives } = buildCoverPlans(gaps.map((g) => ({ startsAt: g.startsAt, endsAt: g.endsAt, required: g.missing })), people);
    return { gaps, uncoveredWorkerMinutes: gapRow?.uncoveredWorkerMinutes ?? 0, plan: best, alternatives };
  });
}

/**
 * Approve a reviewed cover plan: prepares internal proposals for the internal
 * contributors and creates/links ONE recruitment request for the remaining
 * gap. Publishing and hiring stay explicit separate steps. Retry-safe.
 */
export async function approveCoverPlan(shiftId: string): Promise<ActionResult<{ requestId?: string; proposed: number; failures: string[] }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    const shift = findShift(ctx.org.id, shiftId);
    if (!shift) throw new UserFacingError("Shift not found.");
    const planRes = await getCoverPlan(shiftId);
    if (!planRes.ok || !planRes.data) throw new UserFacingError(planRes.ok ? "No cover plan available." : planRes.error);
    const plan = planRes.data.plan;
    const failures: string[] = [];
    let proposed = 0;
    const st = wf();
    for (const c of plan.contributions) {
      if (c.kind !== "internal") continue;
      // Idempotent retry: a live proposal for this person already counts as done.
      const existing = (st.shiftAssignments ?? []).some((a) => a.shiftId === shiftId && a.employeeId === c.personId && a.status !== "declined" && a.status !== "withdrawn");
      if (existing) { proposed++; continue; }
      const r = await assignInternal(shiftId, c.personId, shift.revision);
      if (r.ok) proposed++;
      else failures.push(`Proposal for ${c.name} failed: ${r.error}`);
    }
    // External candidate cover is NEVER confirmed staffing. Any candidate in
    // the plan — even one who could cover every minute — creates/links the
    // approved recruiting next step; only a confirmed eligible assignment
    // (through hiring + rostering) can close the gap.
    const usesExternal = plan.contributions.some((c) => c.kind === "candidate");
    let requestId: string | undefined;
    if (usesExternal || plan.remainingWorkerMinutes > 0) {
      const r = await createRecruitmentRequest(shiftId, "Created from an approved cover plan (Fill these hours). Candidate suggestions are potential cover only — hiring and confirmed rostering remain explicit.");
      if (r.ok && r.data) requestId = r.data.requestId;
      else if (!r.ok) failures.push(`Recruiting next step failed: ${r.error}`);
    }
    workforceAudit(ctx.org.id, ctx.user.id, "roster.cover_plan_approved", shift.id, `proposed ${proposed}, external ${usesExternal}, failures ${failures.length}`);
    commit();
    revalidatePath("/employer/roster");
    if (failures.length && proposed === 0 && !requestId) throw new UserFacingError(`Nothing could be prepared: ${failures.join(" ")}`);
    return { requestId, proposed, failures };
  });
}

/** Live ABA is blocked for synthetic runs and until bank acceptance exists. Never marks anything paid. */
export async function exportAba(payRunId: string): Promise<ActionResult<{ content: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:export_aba");
    await requireUnlocked(ctx);
    const state = wf();
    const runRec = state.payRuns!.find((p) => p.id === payRunId && p.orgId === ctx.org.id);
    if (!runRec) throw new UserFacingError("Pay run not found.");
    if (runRec.synthetic) throw new UserFacingError("Blocked: this is a synthetic pay run. Synthetic calculations cannot produce live payment instructions (see Payroll compliance register).");
    if (runRec.status !== "finalised") throw new UserFacingError("Only a finalised pay run can be exported.");
    throw new UserFacingError("Blocked: live ABA export is not enabled until bank specification acceptance is evidenced.");
    // Unreachable in demo; real generation is generateAba() with bank-issued config.
    void generateAba;
  });
}
