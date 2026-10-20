"use server";

import { revalidatePath } from "next/cache";
import { assertJobAccess, getSessionUser, requireCandidate, requireEmployer } from "@/server/auth/session";
import { commit } from "@/server/demo/store";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";
import { contentHash, internalOptions, outbox, readinessFor, shiftGaps, wf, workforceAudit } from "@/server/services/workforce";
import { notify } from "@/server/services/audit";
import { calculatePay, SYNTHETIC_RULE_PACK, UnsupportedPayrollCase } from "@/lib/payroll/calc";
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
    commit();
    revalidatePath("/employer/roster");
  });
}

export async function assignInternal(shiftId: string, employeeId: string, expectedShiftRevision?: number): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    const state = wf();
    const shift = findShift(ctx.org.id, shiftId);
    const employee = findEmployee(ctx.org.id, employeeId);
    if (!shift || !employee) throw new UserFacingError("Shift or employee not found.");
    if (expectedShiftRevision !== undefined && shift.revision !== expectedShiftRevision) throw new UserFacingError("This shift changed while you were reviewing it. Reload before assigning.");
    const option = internalOptions(state, shift).find((o) => o.employeeId === employeeId);
    if (!option || option.status === "unavailable") throw new UserFacingError(`Cannot assign: ${option?.reasons.join("; ") || "not eligible"}`);
    if ((state.shiftAssignments ?? []).some((a) => a.shiftId === shiftId && a.employeeId === employeeId && a.status !== "declined" && a.status !== "withdrawn")) throw new UserFacingError("Already assigned to this shift.");
    // Revalidate headcount at assignment time: never overfill.
    const coverage = shiftGaps(state, ctx.org.id).find((g) => g.shift.id === shiftId);
    if (coverage && option.coverage.coveredMs > 0) {
      const seg = coverage.gaps[0];
      // Partial cover is allowed only against a real gap segment.
      if (!seg) throw new UserFacingError("This shift is already fully covered.");
    }
    state.shiftAssignments!.unshift({ id: newId("asn"), orgId: ctx.org.id, shiftId, employeeId, startsAt: shift.startsAt, endsAt: shift.endsAt, status: "confirmed", version: 1, createdAt: now(), updatedAt: now() });
    shift.revision++;
    workforceAudit(ctx.org.id, ctx.user.id, "roster.assigned", shift.id, `${employee.fullName} (${option.status})`);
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
    const missing = gap?.gaps[0]?.missing ?? shift.requiredHeadcount;
    const options = internalOptions(state, shift);
    const idempotencyKey = `req_${shift.id}_r${shift.revision}`;
    const existing = state.recruitmentRequests!.find((r) => r.orgId === ctx.org.id && r.idempotencyKey === idempotencyKey && r.status !== "cancelled" && r.status !== "rejected");
    if (existing) return { requestId: existing.id };
    const req: RecruitmentRequest = {
      id: newId("rrq"), orgId: ctx.org.id, gapShiftIds: [shift.id], workplaceId: shift.workplaceId, workplaceLabel: shift.workplaceLabel,
      roleTitle: shift.roleTitle, startsAt: shift.startsAt, endsAt: shift.endsAt, timezone: shift.timezone, requiredHeadcount: missing,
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
    const details = { ...emptyJobDetails(), title: req.roleTitle, industry: state.jobs.find((j) => j.orgId === ctx.org.id)?.industry ?? "Retail", employmentTypes: req.employmentTypes, positions: req.requiredHeadcount, description: `Cover needed at ${req.workplaceLabel} from ${req.startsAt.slice(0, 10)}. Created from an approved roster recruitment request.`, locationLabel: req.workplaceLabel.includes("Melbourne") ? "Melbourne CBD 3000" : "Sydney CBD 2000", city: req.workplaceLabel.includes("Melbourne") ? "Melbourne" : "Sydney", startDate: req.intendedStartDate };
    const res = await createJob(details, [], true);
    const fallback = res.ok ? res : await createJob(details, [], false);
    if (!fallback.ok) throw new UserFacingError(fallback.error);
    req.jobId = fallback.data!.jobId;
    req.status = "recruiting";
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
      startDate: offer.startDate, status: "onboarding", leave: [], version: 1, createdAt: now(), updatedAt: now(),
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
      await requireEmployer("onboarding:review");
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
export async function createTimesheet(input: { employeeId?: string; startsAt: string; endsAt: string; unpaidBreakMinutes: number }): Promise<ActionResult<{ timesheetId: string }>> {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    const employee = input.employeeId ? state.employees!.find((e) => e.id === input.employeeId) : state.employees!.find((e) => e.userId === session.user.id);
    if (!employee) throw new UserFacingError("Employee record not found.");
    const isSelf = employee.userId === session.user.id;
    if (!isSelf) await requireEmployer("roster:edit");
    if (new Date(input.endsAt) <= new Date(input.startsAt)) throw new UserFacingError("Timesheet end must be after start.");
    const overlap = state.timesheets!.some((t) => t.employeeId === employee!.id && t.status !== "returned" && new Date(t.startsAt) < new Date(input.endsAt) && new Date(input.startsAt) < new Date(t.endsAt));
    if (overlap) throw new UserFacingError("This overlaps an existing timesheet entry.");
    const ts: Timesheet = {
      id: newId("tsh"), orgId: employee.orgId, employeeId: employee.id, workplaceLabel: employee.roleTitle, roleTitle: employee.roleTitle, timezone: "Australia/Sydney",
      startsAt: input.startsAt, endsAt: input.endsAt, breaks: input.unpaidBreakMinutes ? [{ startsAt: input.startsAt, endsAt: new Date(new Date(input.startsAt).getTime() + input.unpaidBreakMinutes * 60_000).toISOString(), paid: false }] : [],
      status: "submitted", revision: 1, submittedBy: session.user.id, version: 1, createdAt: now(), updatedAt: now(),
    };
    // Store unpaid break minutes on the break record via duration from startsAt (UI enters minutes; end recomputed at calc)
    state.timesheets!.unshift(ts);
    workforceAudit(employee.orgId, session.user.id, "timesheet.submitted", ts.id, employee.fullName);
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
    ts.version++;
    ts.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, approve ? "timesheet.approved" : "timesheet.returned", ts.id, ts.returnReason ?? "");
    commit();
    revalidatePath("/employer/timesheets");
  });
}

export async function createSyntheticPayRun(): Promise<ActionResult<{ payRunId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:calculate");
    const state = wf();
    const approved = state.timesheets!.filter((t) => t.orgId === ctx.org.id && t.status === "approved" && !t.consumedByPayRunId);
    if (!approved.length) throw new UserFacingError("No approved, unconsumed timesheets for a pay run.");
    const byEmployee = new Map<string, typeof approved>();
    for (const t of approved) byEmployee.set(t.employeeId, [...(byEmployee.get(t.employeeId) ?? []), t]);
    const runId = newId("pay");
    const linesByEmployee = [];
    for (const [employeeId, sheets] of byEmployee) {
      try {
        const calc = calculatePay(sheets.map((s) => ({ startsAt: s.startsAt, endsAt: s.endsAt, unpaidBreakMinutes: s.breaks.filter((b) => !b.paid).reduce((acc, b) => acc + Math.round((new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60_000), 0), timezone: s.timezone })), SYNTHETIC_RULE_PACK);
        linesByEmployee.push({ employeeId, lines: calc.lines, grossCents: calc.grossCents, taxCents: calc.taxCents, superCents: calc.superCents, netCents: calc.netCents });
      } catch (e) {
        if (e instanceof UnsupportedPayrollCase) throw new UserFacingError(e.message);
        throw e;
      }
    }
    const totals = linesByEmployee.reduce((a, l) => ({ grossCents: a.grossCents + l.grossCents, taxCents: a.taxCents + l.taxCents, superCents: a.superCents + l.superCents, netCents: a.netCents + l.netCents }), { grossCents: 0, taxCents: 0, superCents: 0, netCents: 0 });
    state.payRuns!.unshift({
      id: runId, orgId: ctx.org.id, periodStartsAt: approved.map((t) => t.startsAt).sort()[0]!, periodEndsAt: approved.map((t) => t.endsAt).sort().at(-1)!, payDate: now().slice(0, 10),
      status: "calculated", synthetic: true, rulePackId: SYNTHETIC_RULE_PACK.id, inputSnapshot: approved.map((t) => ({ timesheetId: t.id, revision: t.revision })),
      linesByEmployee, totals, createdBy: ctx.user.id, version: 1, createdAt: now(), updatedAt: now(),
    });
    for (const t of approved) { t.consumedByPayRunId = runId; t.updatedAt = now(); }
    workforceAudit(ctx.org.id, ctx.user.id, "payrun.calculated_synthetic", runId, `net ${totals.netCents} cents`);
    commit();
    revalidatePath("/employer/payroll");
    return { payRunId: runId };
  });
}

export async function approvePayRun(payRunId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("payroll:approve");
    const state = wf();
    const runRec = state.payRuns!.find((p) => p.id === payRunId && p.orgId === ctx.org.id);
    if (!runRec) throw new UserFacingError("Pay run not found.");
    if (runRec.createdBy === ctx.user.id) throw new UserFacingError("A different approver must approve this pay run.");
    if (runRec.status !== "calculated") throw new UserFacingError("Only a calculated pay run can be approved.");
    runRec.status = "finalised";
    runRec.approvedBy = ctx.user.id;
    runRec.version++;
    runRec.updatedAt = now();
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

/** Live ABA is blocked for synthetic runs and until bank acceptance exists. Never marks anything paid. */
export async function exportAba(payRunId: string): Promise<ActionResult<{ content: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:export_aba");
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
