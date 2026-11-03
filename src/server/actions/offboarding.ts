"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Employee, OffboardingCase, OffboardingStepKey } from "@/lib/domain/workforce";
import { OFFBOARDING_STEP_KEYS } from "@/lib/domain/workforce";
import {
  emptyOffboardingChecklist,
  isOffboardingChecklistComplete,
  planOffboardingExecuteEffects,
  shouldApplyOffboardingNow,
} from "@/lib/workforce/offboarding";
import { requireEmployer } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { dataMode, getWorkforceRepo } from "@/server/db";
import { notify } from "@/server/services/audit";
import { wf, workforceAudit } from "@/server/services/workforce";
import { employeeJobHref } from "@/lib/workforce/workplace-hrefs";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";

const now = () => new Date().toISOString();

const TERMINATION_REASONS = [
  "voluntary_cessation",
  "ill_health",
  "deceased",
  "redundancy",
  "dismissal",
  "contract_cessation",
  "transfer",
] as const;

function findEmployee(orgId: string, employeeId: string): Employee | undefined {
  return (wf(db()).employees ?? []).find((e) => e.id === employeeId && e.orgId === orgId);
}

function findCase(orgId: string, caseId: string): OffboardingCase | undefined {
  return (wf(db()).offboardingCases ?? []).find((c) => c.id === caseId && c.orgId === orgId);
}

/** Withdraws future assignments (including confirmed). Past confirmed stay. Payslips untouched. */
function withdrawFutureAssignments(orgId: string, employeeId: string, at: string): { withdrawn: number; confirmedFuture: number } {
  const state = wf();
  let withdrawn = 0;
  let confirmedFuture = 0;
  for (const a of state.shiftAssignments ?? []) {
    if (a.orgId !== orgId || a.employeeId !== employeeId) continue;
    if (a.status === "declined" || a.status === "withdrawn") continue;
    if (new Date(a.startsAt).getTime() < Date.now()) continue;
    if (a.status === "confirmed") confirmedFuture++;
    a.status = "withdrawn";
    a.updatedAt = at;
    a.version++;
    withdrawn++;
  }
  return { withdrawn, confirmedFuture };
}

/** Decline pending leave / extra-hours for the employee (demo hygiene). */
function resolvePendingRequests(employee: Employee, at: string): number {
  let n = 0;
  for (const leave of employee.leave ?? []) {
    if (leave.status === "pending") {
      leave.status = "declined";
      leave.note = [leave.note, "Closed by offboarding"].filter(Boolean).join(" · ");
      n++;
    }
  }
  const state = wf();
  for (const req of state.extraHoursRequests ?? []) {
    if (req.employeeId !== employee.id || req.orgId !== employee.orgId) continue;
    if (req.status !== "pending") continue;
    req.status = "declined";
    req.updatedAt = at;
    n++;
  }
  return n;
}

const startSchema = z.object({
  employeeId: z.string().min(1),
  effectiveEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function startOffboardingCase(
  input: z.infer<typeof startSchema>,
): Promise<ActionResult<{ caseId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("employees:offboard");
    const parsed = startSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Choose a team member.");
    const employee = findEmployee(ctx.org.id, parsed.data.employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    if (employee.status === "ended" || employee.status === "inactive") {
      throw new UserFacingError("Employment has already ended. Offboarding does not apply to former employees.");
    }
    const state = wf();
    state.offboardingCases ??= [];
    const open = state.offboardingCases.find(
      (c) => c.orgId === ctx.org.id && c.employeeId === employee.id && (c.status === "draft" || c.status === "ready" || c.status === "scheduled"),
    );
    if (open) return { caseId: open.id };
    const at = now();
    const case_: OffboardingCase = {
      id: newId("offb"),
      orgId: ctx.org.id,
      employeeId: employee.id,
      status: "draft",
      effectiveEndDate: parsed.data.effectiveEndDate ?? at.slice(0, 10),
      futureShiftsDisposition: "withdraw_future",
      checklist: emptyOffboardingChecklist(),
      startedBy: ctx.user.id,
      version: 1,
      createdAt: at,
      updatedAt: at,
    };
    state.offboardingCases.unshift(case_);
    workforceAudit(ctx.org.id, ctx.user.id, "offboarding.started", case_.id, employee.fullName);
    commit();
    revalidatePath("/employer/employees");
    revalidatePath(`/employer/employees/${employee.id}`);
    return { caseId: case_.id };
  });
}

const updateSchema = z.object({
  caseId: z.string().min(1),
  effectiveEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  reason: z.enum(TERMINATION_REASONS).optional(),
  futureShiftsDisposition: z.enum(["withdraw_future", "keep_as_is"]).optional(),
  pendingRequestsNote: z.string().trim().max(500).optional(),
  outstandingTimeNote: z.string().trim().max(500).optional(),
  documentsNote: z.string().trim().max(500).optional(),
  finalPayReviewNote: z.string().trim().max(500).optional(),
  accessRevocationConfirmed: z.boolean().optional(),
  retainOrgMembership: z.boolean().optional(),
  markStepDone: z.enum(OFFBOARDING_STEP_KEYS).optional(),
  markStepNote: z.string().trim().max(500).optional(),
});

export async function updateOffboardingCase(input: z.infer<typeof updateSchema>): Promise<ActionResult<{ status: OffboardingCase["status"] }>> {
  return run(async () => {
    const ctx = await requireEmployer("employees:offboard");
    const parsed = updateSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the offboarding details.");
    const case_ = findCase(ctx.org.id, parsed.data.caseId);
    if (!case_) throw new UserFacingError("Offboarding case not found.");
    if (case_.status === "executed" || case_.status === "cancelled") {
      throw new UserFacingError(`This offboarding case is already ${case_.status}.`);
    }
    const v = parsed.data;
    if (v.effectiveEndDate) {
      case_.effectiveEndDate = v.effectiveEndDate;
      case_.checklist.effectiveEndDate = { done: true, note: case_.checklist.effectiveEndDate?.note };
    }
    if (v.reason) {
      case_.reason = v.reason;
      case_.checklist.reason = { done: true, note: case_.checklist.reason?.note };
    }
    if (v.futureShiftsDisposition) {
      case_.futureShiftsDisposition = v.futureShiftsDisposition;
      case_.checklist.futureShifts = { done: true, note: case_.checklist.futureShifts?.note };
    }
    if (v.pendingRequestsNote !== undefined) {
      case_.pendingRequestsNote = v.pendingRequestsNote;
      case_.checklist.pendingRequests = { done: true, note: v.pendingRequestsNote };
    }
    if (v.outstandingTimeNote !== undefined) {
      case_.outstandingTimeNote = v.outstandingTimeNote;
      case_.checklist.outstandingTime = { done: true, note: v.outstandingTimeNote };
    }
    if (v.documentsNote !== undefined) {
      case_.documentsNote = v.documentsNote;
      case_.checklist.documents = { done: true, note: v.documentsNote };
    }
    if (v.finalPayReviewNote !== undefined) {
      case_.finalPayReviewNote = v.finalPayReviewNote;
      case_.checklist.finalPayReview = { done: true, note: v.finalPayReviewNote };
    }
    if (v.accessRevocationConfirmed !== undefined) {
      case_.accessRevocationConfirmed = v.accessRevocationConfirmed;
      case_.checklist.accessRevocation = { done: v.accessRevocationConfirmed };
    }
    if (v.retainOrgMembership !== undefined) {
      case_.retainOrgMembership = v.retainOrgMembership;
    }
    if (v.markStepDone) {
      const key = v.markStepDone as OffboardingStepKey;
      case_.checklist[key] = { done: true, note: v.markStepNote ?? case_.checklist[key]?.note };
    }
    case_.status = isOffboardingChecklistComplete(case_) ? "ready" : "draft";
    case_.updatedAt = now();
    case_.version++;
    commit();
    revalidatePath("/employer/employees");
    revalidatePath(`/employer/employees/${case_.employeeId}`);
    return { status: case_.status };
  });
}

export async function executeOffboardingCase(
  caseId: string,
): Promise<
  ActionResult<{
    status: OffboardingCase["status"];
    ended: boolean;
    withdrawnAssignments: number;
    payslipsRetained: number;
  }>
> {
  return run(async () => {
    const ctx = await requireEmployer("employees:offboard");
    const case_ = findCase(ctx.org.id, caseId);
    if (!case_) throw new UserFacingError("Offboarding case not found.");
    if (case_.status === "executed") {
      return { status: "executed", ended: true, withdrawnAssignments: 0, payslipsRetained: 0 };
    }
    if (case_.status === "cancelled") throw new UserFacingError("This offboarding case was cancelled.");
    if (case_.status === "scheduled") {
      if (!shouldApplyOffboardingNow(case_.effectiveEndDate)) {
        throw new UserFacingError(`Effective date ${case_.effectiveEndDate} has not arrived yet.`);
      }
    } else if (!isOffboardingChecklistComplete(case_)) {
      throw new UserFacingError("Complete every offboarding step before executing.");
    }
    const employee = findEmployee(ctx.org.id, case_.employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    if (employee.status === "ended") throw new UserFacingError("Employment has already ended.");

    const effects = planOffboardingExecuteEffects(case_.futureShiftsDisposition, case_.effectiveEndDate, new Date(), {
      retainOrgMembership: case_.retainOrgMembership === true,
    });
    const at = now();
    const state = wf();
    const payslipsRetained = (state.payslips ?? []).filter((p) => p.employeeId === employee.id && p.orgId === ctx.org.id).length;

    if (!effects.endEmployment) {
      case_.status = "scheduled";
      case_.updatedAt = at;
      case_.version++;
      // Durable retryable job — processDueOffboardingJobs applies when the date arrives.
      state.scheduledWorkforceJobs ??= [];
      const jobId = newId("wfjob");
      const idempotencyKey = `offboarding_execute:${case_.id}`;
      const existingJob = state.scheduledWorkforceJobs.find((j) => j.idempotencyKey === idempotencyKey && j.status === "pending");
      if (existingJob) {
        case_.scheduledJobId = existingJob.id;
        existingJob.runAfter = `${case_.effectiveEndDate}T00:00:00.000Z`;
        existingJob.updatedAt = at;
      } else {
        state.scheduledWorkforceJobs.unshift({
          id: jobId,
          orgId: ctx.org.id,
          kind: "offboarding_execute",
          payload: { caseId: case_.id, employeeId: employee.id },
          runAfter: `${case_.effectiveEndDate}T00:00:00.000Z`,
          status: "pending",
          attempts: 0,
          idempotencyKey,
          createdAt: at,
          updatedAt: at,
        });
        case_.scheduledJobId = jobId;
      }
      workforceAudit(ctx.org.id, ctx.user.id, "offboarding.scheduled", case_.id, `effective ${case_.effectiveEndDate} job=${case_.scheduledJobId}`);
      commit();
      revalidatePath("/employer/employees");
      revalidatePath(`/employer/employees/${employee.id}`);
      return { status: "scheduled", ended: false, withdrawnAssignments: 0, payslipsRetained };
    }

    const applied = await applyOffboardingTermination({
      case_,
      employee,
      orgName: ctx.org.name,
      actorUserId: ctx.user.id,
      effects,
      at,
    });

    revalidatePath("/employer/employees");
    revalidatePath(`/employer/employees/${employee.id}`);
    revalidatePath("/employer/roster");
    revalidatePath("/employer/payroll/employees");
    revalidatePath("/employer/team");
    return {
      status: "executed",
      ended: true,
      withdrawnAssignments: applied.withdrawnAssignments,
      payslipsRetained,
    };
  });
}

type ScheduledWorkforceJob = NonNullable<ReturnType<typeof wf>["scheduledWorkforceJobs"]>[number];

async function applyOffboardingTermination(args: {
  case_: OffboardingCase;
  employee: Employee;
  orgName: string;
  actorUserId: string;
  effects: ReturnType<typeof planOffboardingExecuteEffects>;
  at: string;
}): Promise<{ withdrawnAssignments: number; membershipRevoked: boolean }> {
  const { case_, employee, orgName, actorUserId, effects, at } = args;
  const state = wf();
  const repo = getWorkforceRepo();

  // Apply termination now. Archive/hide is NOT used here.
  // Demo store holds shared object refs — bump version then upsert without optimistic
  // expectedVersion (would race the in-place bump). Concurrent edits use separate paths.
  employee.status = "ended";
  employee.endDate = case_.effectiveEndDate;
  employee.terminationReason = case_.reason;
  employee.updatedAt = at;
  employee.version++;
  await repo.upsertEmployee(employee);

  let withdrawn = { withdrawn: 0, confirmedFuture: 0 };
  if (effects.withdrawFutureAssignments) {
    withdrawn = withdrawFutureAssignments(case_.orgId, employee.id, at);
  }
  resolvePendingRequests(employee, at);

  let membershipRevoked = false;
  let memberId: string | undefined;
  if (effects.revokeOrgMembership && employee.userId) {
    // Demo-store sole-owner guard (members may be absent in supabase mode — repo revoke still runs).
    const removed = (state.members ?? []).find((m) => m.orgId === case_.orgId && m.userId === employee.userId);
    const isSoleOwner =
      removed?.role === "owner" &&
      (state.members ?? []).filter((m) => m.orgId === case_.orgId && m.role === "owner").length <= 1;
    if (isSoleOwner) {
      case_.retainOrgMembership = true;
      case_.accessRevocationResult = {
        membershipRevoked: false,
        membershipRetained: true,
        memberId: removed?.id,
      };
      workforceAudit(
        case_.orgId,
        actorUserId,
        "offboarding.membership_retained_sole_owner",
        case_.id,
        employee.fullName,
      );
    } else {
      memberId = removed?.id;
      const result = await repo.revokeOrgMembership(case_.orgId, employee.userId);
      membershipRevoked = result.revoked;
    }
  }

  if (!case_.accessRevocationResult) {
    case_.accessRevocationResult = {
      membershipRevoked,
      membershipRetained: !membershipRevoked && case_.retainOrgMembership === true,
      memberId,
    };
  }

  case_.status = "executed";
  case_.executedAt = at;
  case_.executedBy = actorUserId;
  case_.updatedAt = at;
  case_.version++;
  await repo.upsertOffboardingCase(case_);

  if (employee.userId) {
    notify({
      userId: employee.userId,
      kind: "employment",
      title: "Employment ended",
      body: `Your employment with ${orgName} ended on ${case_.effectiveEndDate}. Historical pay remains available.`,
      href: employeeJobHref({ employment: employee.id, view: "overview" }),
      section: "my_job",
    });
  }

  const payslipsRetained = (state.payslips ?? []).filter((p) => p.employeeId === employee.id && p.orgId === case_.orgId).length;
  workforceAudit(
    case_.orgId,
    actorUserId,
    "offboarding.executed",
    case_.id,
    `${employee.fullName} · withdrew ${withdrawn.withdrawn} future assignment(s) · membershipRevoked=${membershipRevoked} · payslips retained ${payslipsRetained}`,
  );
  // Demo-only side effects (assignments, leave, jobs, audit/notify) need an explicit commit.
  if (dataMode() === "demo") commit();
  return { withdrawnAssignments: withdrawn.withdrawn, membershipRevoked };
}

/**
 * Process due scheduled offboarding jobs (demo store). Idempotent per case.
 * Call from a cron/route in production; tests invoke directly.
 */
export async function processDueOffboardingJobs(asOf = new Date()): Promise<ActionResult<{ processed: number; succeeded: number }>> {
  return run(async () => {
    const state = wf();
    state.scheduledWorkforceJobs ??= [];
    const due = (state.scheduledWorkforceJobs as ScheduledWorkforceJob[]).filter(
      (j) => j.kind === "offboarding_execute" && j.status === "pending" && new Date(j.runAfter).getTime() <= asOf.getTime(),
    );
    let succeeded = 0;
    for (const job of due) {
      job.status = "running";
      job.attempts++;
      job.updatedAt = now();
      const case_ = (state.offboardingCases ?? []).find((c) => c.id === job.payload.caseId && c.orgId === job.orgId);
      if (!case_) {
        job.status = "failed";
        job.lastError = "Offboarding case missing";
        continue;
      }
      if (case_.status === "executed") {
        job.status = "succeeded";
        succeeded++;
        continue;
      }
      const employee = findEmployee(job.orgId, case_.employeeId);
      if (!employee) {
        job.status = "failed";
        job.lastError = "Employee missing";
        continue;
      }
      if (employee.status === "ended") {
        case_.status = "executed";
        job.status = "succeeded";
        succeeded++;
        continue;
      }
      if (!shouldApplyOffboardingNow(case_.effectiveEndDate, asOf)) {
        job.status = "pending";
        continue;
      }
      const org = state.organisations.find((o) => o.id === job.orgId);
      const effects = planOffboardingExecuteEffects(case_.futureShiftsDisposition, case_.effectiveEndDate, asOf, {
        retainOrgMembership: case_.retainOrgMembership === true,
      });
      await applyOffboardingTermination({
        case_,
        employee,
        orgName: org?.name ?? "organisation",
        actorUserId: case_.startedBy,
        effects,
        at: now(),
      });
      job.status = "succeeded";
      succeeded++;
    }
    // Job status transitions are demo-store only.
    if (dataMode() === "demo") commit();
    return { processed: due.length, succeeded };
  });
}

