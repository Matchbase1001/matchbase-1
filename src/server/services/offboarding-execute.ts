import "server-only";
import type { Employee, OffboardingCase, ScheduledWorkforceJob } from "@/lib/domain/workforce";
import { planOffboardingExecuteEffects } from "@/lib/workforce/offboarding";
import { employeeJobHref } from "@/lib/workforce/workplace-hrefs";
import { dataMode, getWorkforceRepo } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { notify } from "@/server/services/audit";
import { wf, workforceAudit } from "@/server/services/workforce";
import { newId } from "@/server/util/ids";

const nowIso = () => new Date().toISOString();

/** Withdraws future assignments (including confirmed). Past confirmed stay. Payslips untouched. */
export async function withdrawFutureAssignments(
  orgId: string,
  employeeId: string,
  at: string,
): Promise<{ withdrawn: number; confirmedFuture: number }> {
  const repo = getWorkforceRepo();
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

export async function applyOffboardingTermination(args: {
  case_: OffboardingCase;
  employee: Employee;
  orgName: string;
  actorUserId: string;
  effects: ReturnType<typeof planOffboardingExecuteEffects>;
  at: string;
}): Promise<{ withdrawnAssignments: number; membershipRevoked: boolean }> {
  const { case_, employee, orgName, actorUserId, effects, at } = args;
  const state = dataMode() === "demo" ? wf() : null;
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
    withdrawn = await withdrawFutureAssignments(case_.orgId, employee.id, at);
  }
  if (dataMode() === "demo") resolvePendingRequests(employee, at);

  let membershipRevoked = false;
  let memberId: string | undefined;
  if (effects.revokeOrgMembership && employee.userId) {
    // Demo-store sole-owner guard (members may be absent in supabase mode — repo revoke still runs).
    const members = state?.members ?? [];
    const removed = members.find((m) => m.orgId === case_.orgId && m.userId === employee.userId);
    const isSoleOwner =
      removed?.role === "owner" && members.filter((m) => m.orgId === case_.orgId && m.role === "owner").length <= 1;
    if (isSoleOwner) {
      case_.retainOrgMembership = true;
      case_.accessRevocationResult = {
        membershipRevoked: false,
        membershipRetained: true,
        memberId: removed?.id,
      };
      if (dataMode() === "demo") {
        workforceAudit(
          case_.orgId,
          actorUserId,
          "offboarding.membership_retained_sole_owner",
          case_.id,
          employee.fullName,
        );
      }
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

  if (dataMode() === "demo") {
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
    const payslipsRetained = (state?.payslips ?? []).filter(
      (p) => p.employeeId === employee.id && p.orgId === case_.orgId,
    ).length;
    workforceAudit(
      case_.orgId,
      actorUserId,
      "offboarding.executed",
      case_.id,
      `${employee.fullName} · withdrew ${withdrawn.withdrawn} future assignment(s) · membershipRevoked=${membershipRevoked} · payslips retained ${payslipsRetained}`,
    );
    // Demo-only side effects (assignments, leave, jobs, audit/notify) need an explicit commit.
    commit();
  }
  return { withdrawnAssignments: withdrawn.withdrawn, membershipRevoked };
}

/** Ensure a durable pending offboarding_execute job exists for a scheduled case. */
export async function upsertOffboardingExecuteJob(args: {
  orgId: string;
  caseId: string;
  employeeId: string;
  effectiveEndDate: string;
  existingJobId?: string;
}): Promise<ScheduledWorkforceJob> {
  const repo = getWorkforceRepo();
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
