import "server-only";
import type { Employee, OffboardingCase, ScheduledWorkforceJob } from "@/lib/domain/workforce";
import { planOffboardingExecuteEffects } from "@/lib/workforce/offboarding";
import { employeeJobHref } from "@/lib/workforce/workplace-hrefs";
import { dataMode, getWorkforceRepo } from "@/server/db";
import type { WorkforceRepo } from "@/server/db/workforce-repo";
import { commit, db } from "@/server/demo/store";
import { emitNotification, recordAuditEvent } from "@/server/services/notifications";
import { offboardingSourceKey } from "@/lib/notifications/idempotency";
import { wf } from "@/server/services/workforce";
import { newId } from "@/server/util/ids";

const nowIso = () => new Date().toISOString();

export type OffboardingExecuteEffects = ReturnType<typeof planOffboardingExecuteEffects>;

export function isOffboardingExecutionComplete(
  case_: OffboardingCase,
  effects: OffboardingExecuteEffects,
): boolean {
  const progress = case_.executionProgress ?? {};
  if (effects.endEmployment && !progress.endEmploymentDone) return false;
  if (effects.withdrawFutureAssignments && !progress.withdrawFutureAssignmentsDone) return false;
  // Access step must be recorded whether revoked, retained (authorised), or sole-owner retained.
  if (!progress.revokeOrgMembershipDone) return false;
  if (!progress.caseMarkedExecutedDone) return false;
  return case_.status === "executed";
}

function ensureProgress(case_: OffboardingCase): NonNullable<OffboardingCase["executionProgress"]> {
  case_.executionProgress ??= {};
  return case_.executionProgress;
}

/** Withdraws future assignments (including confirmed). Past confirmed stay. Payslips untouched. */
export async function withdrawFutureAssignments(
  orgId: string,
  employeeId: string,
  at: string,
  repo: WorkforceRepo = getWorkforceRepo(),
): Promise<{ withdrawn: number; confirmedFuture: number }> {
  const assignments = await repo.listShiftAssignments(orgId, { employeeId });
  let withdrawn = 0;
  let confirmedFuture = 0;
  const nowMs = Date.now();
  for (const a of assignments) {
    if (a.status === "declined" || a.status === "withdrawn") continue;
    if (new Date(a.startsAt).getTime() < nowMs) continue;
    if (a.status === "confirmed") confirmedFuture++;
    await repo.upsertShiftAssignment({
      ...a,
      status: "withdrawn",
      updatedAt: at,
      version: a.version + 1,
    });
    withdrawn++;
  }
  return { withdrawn, confirmedFuture };
}

/** Decline pending leave / extra-hours for the employee (demo hygiene). */
export function resolvePendingRequests(employee: Employee, at: string): number {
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

async function persistCaseProgress(repo: WorkforceRepo, case_: OffboardingCase, at: string): Promise<void> {
  case_.updatedAt = at;
  case_.version++;
  await repo.upsertOffboardingCase(case_);
}

/**
 * Apply (or resume) offboarding termination effects.
 *
 * Prefer access revocation + future-assignment disposition before marking
 * employment ended. Each required step is recorded on `executionProgress` so a
 * crash mid-pipeline can resume without treating `employee.status === ended`
 * alone as success while membership/assignments remain active.
 */
export async function applyOffboardingTermination(args: {
  case_: OffboardingCase;
  employee: Employee;
  orgName: string;
  actorUserId: string;
  effects: OffboardingExecuteEffects;
  at: string;
  /** When set (worker path), all writes go through this repo — do not mix clients. */
  repo?: WorkforceRepo;
  /** Optional lease heartbeat after each durable step. */
  onStepComplete?: () => Promise<void>;
}): Promise<{ withdrawnAssignments: number; membershipRevoked: boolean; resumed: boolean }> {
  const { case_, employee, orgName, actorUserId, effects, at, onStepComplete } = args;
  const repo = args.repo ?? getWorkforceRepo();
  const state = dataMode() === "demo" ? wf() : null;
  const progress = ensureProgress(case_);
  const resumed = Boolean(
    progress.endEmploymentDone ||
      progress.withdrawFutureAssignmentsDone ||
      progress.revokeOrgMembershipDone ||
      progress.caseMarkedExecutedDone,
  );

  const heartbeat = async () => {
    if (onStepComplete) await onStepComplete();
  };

  let withdrawn = { withdrawn: 0, confirmedFuture: 0 };

  // 1) Future shifts — before ending employment when still incomplete.
  if (effects.withdrawFutureAssignments && !progress.withdrawFutureAssignmentsDone) {
    withdrawn = await withdrawFutureAssignments(case_.orgId, employee.id, at, repo);
    progress.withdrawFutureAssignmentsDone = true;
    await persistCaseProgress(repo, case_, at);
    await heartbeat();
  } else if (!effects.withdrawFutureAssignments) {
    progress.withdrawFutureAssignmentsDone = true;
  }

  if (dataMode() === "demo") resolvePendingRequests(employee, at);

  // 2) Membership revoke / sole-owner retain — before or with status=ended.
  let membershipRevoked = case_.accessRevocationResult?.membershipRevoked === true;
  if (!progress.revokeOrgMembershipDone) {
    if (effects.revokeOrgMembership && employee.userId) {
      const removed = await repo.findOrgMembership(case_.orgId, employee.userId);
      const ownerCount = removed?.role === "owner" ? await repo.countOrgOwners(case_.orgId) : 0;
      const isSoleOwner = removed?.role === "owner" && ownerCount <= 1;
      if (isSoleOwner) {
        case_.retainOrgMembership = true;
        case_.accessRevocationResult = {
          membershipRevoked: false,
          membershipRetained: true,
          memberId: removed?.id,
        };
        membershipRevoked = false;
        await recordAuditEvent({
          orgId: case_.orgId,
          actorId: actorUserId,
          action: "offboarding.membership_retained_sole_owner",
          targetType: "workforce",
          targetId: case_.id,
          detail: employee.fullName,
          idempotencyKey: `audit:offboarding.membership_retained_sole_owner:${case_.id}`,
        });
      } else {
        const result = await repo.revokeOrgMembership(case_.orgId, employee.userId);
        membershipRevoked = result.revoked;
        case_.accessRevocationResult = {
          membershipRevoked,
          membershipRetained: false,
          memberId: removed?.id,
        };
      }
    } else {
      // retainOrgMembership authorised, or no user linked — record retention/skip.
      case_.accessRevocationResult = {
        membershipRevoked: false,
        membershipRetained: case_.retainOrgMembership === true,
        memberId: case_.accessRevocationResult?.memberId,
      };
      membershipRevoked = false;
    }
    progress.revokeOrgMembershipDone = true;
    await persistCaseProgress(repo, case_, at);
    await heartbeat();
  }

  // 3) End employment (idempotent if already ended from a prior partial run).
  if (effects.endEmployment && !progress.endEmploymentDone) {
    if (employee.status !== "ended") {
      employee.status = "ended";
      employee.endDate = case_.effectiveEndDate;
      employee.terminationReason = case_.reason;
      employee.updatedAt = at;
      employee.version++;
      await repo.upsertEmployee(employee);
    } else {
      // Crash recovery: status already ended — still mark the step done and finish remaining work.
      if (!employee.endDate) employee.endDate = case_.effectiveEndDate;
      if (!employee.terminationReason && case_.reason) employee.terminationReason = case_.reason;
      employee.updatedAt = at;
      await repo.upsertEmployee(employee);
    }
    progress.endEmploymentDone = true;
    await persistCaseProgress(repo, case_, at);
    await heartbeat();
  } else if (!effects.endEmployment) {
    progress.endEmploymentDone = true;
  } else if (employee.status === "ended") {
    progress.endEmploymentDone = true;
  }

  // 4) Mark case executed only after required access/assignment steps.
  if (!progress.caseMarkedExecutedDone) {
    if (!case_.accessRevocationResult) {
      case_.accessRevocationResult = {
        membershipRevoked,
        membershipRetained: !membershipRevoked && case_.retainOrgMembership === true,
      };
    }
    case_.status = "executed";
    case_.executedAt = case_.executedAt ?? at;
    case_.executedBy = case_.executedBy ?? actorUserId;
    case_.updatedAt = at;
    progress.caseMarkedExecutedDone = true;
    case_.version++;
    await repo.upsertOffboardingCase(case_);
    await heartbeat();
  }

  // Durable notify/audit after case is marked executed (idempotent on case id).
  // Runs in demo + supabase; never fabricates email delivery.
  const payslipsRetained =
    dataMode() === "demo"
      ? (state?.payslips ?? []).filter((p) => p.employeeId === employee.id && p.orgId === case_.orgId).length
      : undefined;
  if (employee.userId) {
    await emitNotification({
      userId: employee.userId,
      orgId: case_.orgId,
      kind: "employment",
      title: "Employment ended",
      body: `Your employment with ${orgName} ended on ${case_.effectiveEndDate}. Historical pay remains available.`,
      href: employeeJobHref({ employment: employee.id, view: "overview" }),
      section: "my_job",
      sourceKey: offboardingSourceKey(case_.id),
      idempotencyKey: `offboarding.executed:${case_.id}:emp`,
    });
  }
  await recordAuditEvent({
    orgId: case_.orgId,
    actorId: actorUserId,
    action: "offboarding.executed",
    targetType: "workforce",
    targetId: case_.id,
    detail: `${employee.fullName} · withdrew ${withdrawn.withdrawn} future assignment(s) · membershipRevoked=${membershipRevoked}${payslipsRetained !== undefined ? ` · payslips retained ${payslipsRetained}` : ""}`,
    idempotencyKey: `audit:offboarding.executed:${case_.id}`,
  });
  if (dataMode() === "demo") commit();

  return { withdrawnAssignments: withdrawn.withdrawn, membershipRevoked, resumed };
}

/** Ensure a durable pending offboarding_execute job exists for a scheduled case. */
export async function upsertOffboardingExecuteJob(args: {
  orgId: string;
  caseId: string;
  employeeId: string;
  effectiveEndDate: string;
  existingJobId?: string;
  repo?: WorkforceRepo;
}): Promise<ScheduledWorkforceJob> {
  const repo = args.repo ?? getWorkforceRepo();
  const at = nowIso();
  const idempotencyKey = `offboarding_execute:${args.caseId}`;
  const runAfter = `${args.effectiveEndDate}T00:00:00.000Z`;

  const existing =
    (args.existingJobId ? await repo.getScheduledJob(args.orgId, args.existingJobId) : null) ??
    (await repo.getScheduledJobByIdempotencyKey(idempotencyKey));

  if (existing && existing.status !== "succeeded" && existing.status !== "running") {
    const updated: ScheduledWorkforceJob = {
      ...existing,
      runAfter,
      nextAttemptAt: undefined,
      lastError: undefined,
      leaseExpiresAt: undefined,
      status: "pending",
      attempts: existing.status === "cancelled" || existing.status === "failed" ? 0 : existing.attempts,
      payload: { caseId: args.caseId, employeeId: args.employeeId },
      updatedAt: at,
    };
    return repo.upsertScheduledJob(updated);
  }
  if (existing && existing.status === "running") {
    return existing;
  }

  const job: ScheduledWorkforceJob = {
    id: newId("wfjob"),
    orgId: args.orgId,
    kind: "offboarding_execute",
    payload: { caseId: args.caseId, employeeId: args.employeeId },
    runAfter,
    status: "pending",
    attempts: 0,
    idempotencyKey,
    createdAt: at,
    updatedAt: at,
  };
  return repo.upsertScheduledJob(job);
}

export function findDemoEmployee(orgId: string, employeeId: string): Employee | undefined {
  return (wf(db()).employees ?? []).find((e) => e.id === employeeId && e.orgId === orgId);
}

export function findDemoOffboardingCase(orgId: string, caseId: string): OffboardingCase | undefined {
  return (wf(db()).offboardingCases ?? []).find((c) => c.id === caseId && c.orgId === orgId);
}
