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
import {
  compareWhatChangesFingerprint,
  previewOffboardingChanges,
  STALE_WHAT_CHANGES_MESSAGE,
  type WhatChangesPreview,
} from "@/lib/workforce/what-changes";
import { requireEmployer } from "@/server/auth/session";
import { commit } from "@/server/demo/store";
import { dataMode, getWorkforceRepo } from "@/server/db";
import {
  applyOffboardingTermination,
  upsertOffboardingExecuteJob,
} from "@/server/services/offboarding-execute";
import { wf, workforceAudit } from "@/server/services/workforce";
import { newId } from "@/server/util/ids";
import { run as runAction, UserFacingError, type ActionResult } from "./result";
import { withLivePayrollSession } from "@/server/payroll/live-workspace";

async function run<T>(fn: () => Promise<T> | T): Promise<ActionResult<T>> {
  return runAction(() => withLivePayrollSession(fn));
}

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

async function loadEmployee(orgId: string, employeeId: string): Promise<Employee | null> {
  return getWorkforceRepo().getEmployee(orgId, employeeId);
}

async function loadCase(orgId: string, caseId: string): Promise<OffboardingCase | null> {
  return getWorkforceRepo().getOffboardingCase(orgId, caseId);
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
    const employee = await loadEmployee(ctx.org.id, parsed.data.employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    if (employee.status === "ended" || employee.status === "inactive") {
      throw new UserFacingError("Employment has already ended. Offboarding does not apply to former employees.");
    }
    const repo = getWorkforceRepo();
    const existing = await repo.listOffboardingCases(ctx.org.id, { employeeId: employee.id });
    const open = existing.find((c) => c.status === "draft" || c.status === "ready" || c.status === "scheduled");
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
    await repo.upsertOffboardingCase(case_);
    workforceAudit(ctx.org.id, ctx.user.id, "offboarding.started", case_.id, employee.fullName);
    if (dataMode() === "demo") commit();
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
    const case_ = await loadCase(ctx.org.id, parsed.data.caseId);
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
      if (v.retainOrgMembership && !ctx.can("employees:offboard")) {
        throw new UserFacingError("Retaining organisation membership after offboarding requires offboarding permission.");
      }
      case_.retainOrgMembership = v.retainOrgMembership;
      if (v.retainOrgMembership) {
        workforceAudit(
          ctx.org.id,
          ctx.user.id,
          "offboarding.membership_retain_authorised",
          case_.id,
          `retainOrgMembership=true by ${ctx.user.id}`,
        );
      }
    }
    if (v.markStepDone) {
      const key = v.markStepDone as OffboardingStepKey;
      case_.checklist[key] = { done: true, note: v.markStepNote ?? case_.checklist[key]?.note };
    }
    case_.status = isOffboardingChecklistComplete(case_) ? "ready" : "draft";
    case_.updatedAt = now();
    case_.version++;
    await getWorkforceRepo().upsertOffboardingCase(case_);
    if (dataMode() === "demo") commit();
    revalidatePath("/employer/employees");
    revalidatePath(`/employer/employees/${case_.employeeId}`);
    return { status: case_.status };
  });
}

export async function cancelOffboardingCase(caseId: string): Promise<ActionResult<{ status: "cancelled" }>> {
  return run(async () => {
    const ctx = await requireEmployer("employees:offboard");
    const case_ = await loadCase(ctx.org.id, caseId);
    if (!case_) throw new UserFacingError("Offboarding case not found.");
    if (case_.status === "executed") throw new UserFacingError("Executed offboarding cannot be cancelled.");
    if (case_.status === "cancelled") return { status: "cancelled" as const };
    const at = now();
    case_.status = "cancelled";
    case_.updatedAt = at;
    case_.version++;
    await getWorkforceRepo().upsertOffboardingCase(case_);

    if (case_.scheduledJobId) {
      const job = await getWorkforceRepo().getScheduledJob(ctx.org.id, case_.scheduledJobId);
      if (job && (job.status === "pending" || job.status === "running")) {
        job.status = "cancelled";
        job.updatedAt = at;
        await getWorkforceRepo().updateScheduledJob(job);
      }
    }
    workforceAudit(ctx.org.id, ctx.user.id, "offboarding.cancelled", case_.id, case_.employeeId);
    if (dataMode() === "demo") commit();
    revalidatePath("/employer/employees");
    revalidatePath(`/employer/employees/${case_.employeeId}`);
    return { status: "cancelled" as const };
  });
}

async function buildOffboardingWhatChanges(orgId: string, case_: OffboardingCase, employee: Employee): Promise<WhatChangesPreview> {
  const repo = getWorkforceRepo();
  const assignments = await repo.listShiftAssignments(orgId, { employeeId: employee.id });
  // Extra hours / swaps / pay runs remain demo-store until supabase adapters land — preview still works for assignments + leave + access.
  const state = dataMode() === "demo" ? wf() : null;
  const draftPayRuns = (state?.payRuns ?? []).filter(
    (p) => p.orgId === orgId && (p.status === "draft" || p.status === "calculated"),
  );
  const pendingExtraHours = (state?.extraHoursRequests ?? []).filter(
    (r) => r.orgId === orgId && r.employeeId === employee.id && r.status === "pending",
  );
  const pendingSwaps = (state?.shiftSwapRequests ?? []).filter(
    (r) =>
      r.orgId === orgId &&
      (r.fromEmployeeId === employee.id || r.toEmployeeId === employee.id) &&
      (r.status === "requested" || r.status === "accepted"),
  );
  return previewOffboardingChanges({
    orgId,
    employee,
    case_,
    assignments,
    pendingLeave: employee.leave?.filter((l) => l.status === "pending"),
    pendingExtraHours,
    pendingSwaps,
    draftPayRuns,
  });
}

/** Preview What changes? for offboarding execute/schedule — does not run execute. */
export async function previewOffboardingCase(
  caseId: string,
  plannedFingerprint?: string,
): Promise<
  ActionResult<{
    whatChanges: WhatChangesPreview;
    whatChangesStillValid: boolean;
    whatChangesDiverged: string[];
  }>
> {
  return run(async () => {
    const ctx = await requireEmployer("employees:offboard");
    const case_ = await loadCase(ctx.org.id, caseId);
    if (!case_) throw new UserFacingError("Offboarding case not found.");
    if (case_.status === "executed" || case_.status === "cancelled") {
      throw new UserFacingError(`This offboarding case is already ${case_.status}.`);
    }
    const employee = await loadEmployee(ctx.org.id, case_.employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    const whatChanges = await buildOffboardingWhatChanges(ctx.org.id, case_, employee);
    const check = compareWhatChangesFingerprint(plannedFingerprint, whatChanges);
    return {
      whatChanges,
      whatChangesStillValid: check.stillValid,
      whatChangesDiverged: check.diverged,
    };
  });
}

export async function executeOffboardingCase(
  caseId: string,
  plannedFingerprint?: string,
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
    const case_ = await loadCase(ctx.org.id, caseId);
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
    const employee = await loadEmployee(ctx.org.id, case_.employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    if (employee.status === "ended") throw new UserFacingError("Employment has already ended.");

    // Revalidate What changes? before durable execute/schedule — never skip lease/progress recovery path.
    if (plannedFingerprint) {
      const whatChanges = await buildOffboardingWhatChanges(ctx.org.id, case_, employee);
      const check = compareWhatChangesFingerprint(plannedFingerprint, whatChanges);
      if (!check.stillValid) throw new UserFacingError(STALE_WHAT_CHANGES_MESSAGE);
    }

    const effects = planOffboardingExecuteEffects(case_.futureShiftsDisposition, case_.effectiveEndDate, new Date(), {
      retainOrgMembership: case_.retainOrgMembership === true,
    });
    const at = now();
    const repo = getWorkforceRepo();
    const payslipsRetained =
      dataMode() === "demo"
        ? (wf().payslips ?? []).filter((p) => p.employeeId === employee.id && p.orgId === ctx.org.id).length
        : 0;

    if (!effects.endEmployment) {
      case_.status = "scheduled";
      case_.updatedAt = at;
      case_.version++;
      const job = await upsertOffboardingExecuteJob({
        orgId: ctx.org.id,
        caseId: case_.id,
        employeeId: employee.id,
        effectiveEndDate: case_.effectiveEndDate,
        existingJobId: case_.scheduledJobId,
      });
      case_.scheduledJobId = job.id;
      await repo.upsertOffboardingCase(case_);
      workforceAudit(ctx.org.id, ctx.user.id, "offboarding.scheduled", case_.id, `effective ${case_.effectiveEndDate} job=${case_.scheduledJobId}`);
      if (dataMode() === "demo") commit();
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

/**
 * @deprecated Not a user-callable action. Scheduled offboarding runs via
 * POST /api/internal/offboarding/run with OFFBOARDING_JOB_SECRET.
 * Kept only so accidental imports fail closed rather than process jobs.
 */
export async function processDueOffboardingJobs(): Promise<ActionResult<never>> {
  return {
    ok: false,
    error: "Scheduled offboarding is processed by the internal worker only. Use POST /api/internal/offboarding/run with OFFBOARDING_JOB_SECRET.",
  };
}
