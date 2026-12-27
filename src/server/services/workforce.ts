import "server-only";
import { createHash } from "node:crypto";
import type { DemoState } from "@/server/demo/state";
import { db } from "@/server/demo/store";
import { ensureWorkforce } from "@/server/demo/workforce-backfill";
import { isLivePayrollWorkspace } from "@/server/payroll/live-als";
import { computeCoverage, internalOption, type InternalOption } from "@/lib/workforce/coverage";
import { zonedParts } from "@/lib/workforce/intervals";
import { computeReadiness } from "@/lib/workforce/readiness";
import { SYNTHETIC_RULE_PACK } from "@/lib/payroll/calc";
import type { Employee, PayrollReadinessSnapshot, ShiftAssignment, ShiftDemand, Timesheet } from "@/lib/domain/workforce";
import { audit, notify } from "./audit";
import { newId } from "@/server/util/ids";

export function wf(state?: DemoState) {
  // Defaulting to db() throws StorageError when APP_DATA_MODE=supabase
  // unless a live payroll workspace is active for this request.
  const next = state ?? db();
  if (isLivePayrollWorkspace(next)) {
    next.employees ??= [];
    next.shiftDemands ??= [];
    next.shiftAssignments ??= [];
    next.offers ??= [];
    next.contracts ??= [];
    next.onboardingTasks ??= [];
    next.payrollProfiles ??= [];
    next.paySchedules ??= [];
    next.payrollHandoffs ??= [];
    next.timesheets ??= [];
    next.payRuns ??= [];
    next.payslips ??= [];
    next.abaExports ??= [];
    next.paymentSubmissions ??= [];
    next.stpSubmissions ??= [];
    next.superSandboxSubmissions ??= [];
    next.employmentInvitations ??= [];
    next.availabilityRequests ??= [];
    return next;
  }
  return ensureWorkforce(next);
}

export { findOpenEmployment, findOpenEmploymentInWorkspace, consolidateDuplicateEmployees } from "@/server/demo/employee-dedupe";

export function contentHash(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

export function shiftGaps(
  state: Pick<DemoState, "shiftDemands" | "shiftAssignments">,
  orgId: string,
  opts?: { assignmentStatuses?: readonly string[] },
) {
  // Default stays confirmed-only: a proposal is not operational cover.
  // The schedule passes proposed/accepted/confirmed so a shift created on a
  // person's row is not also shown as unfilled.
  const statuses = new Set(opts?.assignmentStatuses ?? ["confirmed"]);
  return (state.shiftDemands ?? [])
    .filter((s) => s.orgId === orgId && s.status !== "cancelled")
    .map((shift) => {
      const assignments = (state.shiftAssignments ?? []).filter((a) => a.shiftId === shift.id && statuses.has(a.status));
      const coverage = computeCoverage(shift, assignments);
      return { shift, ...coverage };
    });
}

/**
 * Deduplicated gap queue. Keys bind demand revision + exact interval +
 * headcount, so the same gap never alerts twice, while any demand change
 * produces a fresh key. Derived from live records — no stored counters.
 */
export function gapQueue(state: DemoState, orgId: string, opts?: { assignmentStatuses?: readonly string[] }) {
  return shiftGaps(state, orgId, opts).flatMap(({ shift, gaps }) =>
    gaps.map((g) => ({
      key: `${shift.id}@r${shift.revision}:${g.startsAt}..${g.endsAt}:x${g.missing}`,
      shiftId: shift.id, roleTitle: shift.roleTitle, workplaceLabel: shift.workplaceLabel, timezone: shift.timezone,
      startsAt: g.startsAt, endsAt: g.endsAt, missing: g.missing,
    })),
  );
}

/** Queue one in-app manager alert per NEW gap key (delivery stays honestly in_app_only — no provider is configured). */
export function queueGapAlerts(state: DemoState, orgId: string, opts?: { assignmentStatuses?: readonly string[] }) {
  wf(state);
  const seen = new Set((state.outboxEvents ?? []).map((e) => e.summary));
  for (const g of gapQueue(state, orgId, opts)) {
    const tag = `[gap:${g.key}]`;
    if ([...seen].some((s) => s.includes(tag))) continue;
    outbox(orgId, "roster.gap_open", `${tag} ${g.missing} more ${g.roleTitle} needed at ${g.workplaceLabel} (${g.startsAt}). Review cover in Roster.`);
  }
}

export function internalOptions(state: DemoState, shift: ShiftDemand): InternalOption[] {
  // Live Schedule passes a workforce slice with no demo organisations.
  // Demo backfill belongs on the demo store load, not on this read.
  const assignments = (state.shiftAssignments ?? []).filter((a) => a.orgId === shift.orgId);
  return (state.employees ?? []).filter((e) => e.orgId === shift.orgId).map((e) => internalOption(e, shift, assignments));
}

export function readinessFor(state: DemoState, employee: Employee): PayrollReadinessSnapshot {
  wf(state);
  const contract = (state.contracts ?? []).filter((c) => c.employeeId === employee.id || (c.offerId && state.offers?.some((o) => o.id === c.offerId && o.id === employee.sourceOfferId))).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const profile = (state.payrollProfiles ?? []).find((p) => p.employeeId === employee.id);
  const tasks = (state.onboardingTasks ?? []).filter((t) => t.employeeId === employee.id);
  const onboardingReviewed = tasks.length > 0 && tasks.every((t) => t.status === "reviewed");
  const handoff = (state.payrollHandoffs ?? []).filter((h) => h.employeeId === employee.id).sort((a, b) => b.acceptedAt.localeCompare(a.acceptedAt))[0];
  return computeReadiness({
    employee,
    contract,
    profile,
    rule: SYNTHETIC_RULE_PACK,
    onboardingReviewed,
    handoffFingerprint: handoff?.fingerprint,
    payDate: new Date().toISOString().slice(0, 10),
  });
}

export function outbox(orgId: string, type: string, summary: string) {
  const state = db();
  wf(state);
  state.outboxEvents!.unshift({ id: newId("out"), orgId, type, summary, delivery: "blocked_no_provider", attempts: 0, createdAt: new Date().toISOString() });
}

/** Shared onboarding checklist used by both accepted offers and accepted employment invitations. */
export const ONBOARDING_TASK_DEFS = [
  ["identity_contact", "Legal identity and contact details"], ["emergency_contact", "Emergency contact"], ["work_rights", "Work-rights evidence"],
  ["credentials", "Role-required credentials"], ["employment_terms", "Employment terms confirmed"], ["payroll_setup", "Payroll setup: tax, bank and super (through Xero)"],
] as const;

/** Seeds the onboarding checklist + status-only payroll profile for a newly created employee. Idempotent: skips task kinds and payroll profiles that already exist. */
export function seedOnboarding(state: DemoState, employee: { id: string; orgId: string }, provenance: string) {
  const s = wf(state);
  const at = new Date().toISOString();
  s.onboardingTasks ??= [];
  s.payrollProfiles ??= [];
  const existingKinds = new Set(s.onboardingTasks.filter((t) => t.employeeId === employee.id && t.orgId === employee.orgId).map((t) => t.kind));
  for (const [kind, label] of ONBOARDING_TASK_DEFS) {
    if (existingKinds.has(kind)) continue;
    s.onboardingTasks.push({ id: newId("tsk"), orgId: employee.orgId, employeeId: employee.id, kind, label, status: "not_started", provenance, updatedAt: at });
  }
  if (!s.payrollProfiles.some((p) => p.employeeId === employee.id && p.orgId === employee.orgId)) {
    s.payrollProfiles.push({ id: newId("ppr"), orgId: employee.orgId, employeeId: employee.id, taxDeclarationStatus: "missing", bankStatus: "missing", superStatus: "missing", updatedAt: at, version: 1 });
  }
}

export function workforceAudit(orgId: string, actorId: string, action: string, targetId: string, detail: string) {
  audit({ orgId, actorId, action, targetType: "workforce", targetId, detail });
}

/**
 * Roster → timesheet prefill on confirm.
 * Confirmed schedule ≠ worked hours ≠ approved pay.
 * - Assignment end still in the future → `draft` (prefill only; not submitted/approved).
 * - Assignment end in the past → `submitted` (ready for manager approval), never auto-approved
 *   unless an explicit org policy opts in (default: false; not enabled here).
 * Returns null if the entry is already reserved/consumed by a pay run (left unchanged).
 */
export function syncTimesheetFromConfirmedAssignment(
  state: DemoState,
  assignment: ShiftAssignment,
  shift: ShiftDemand,
  actorId: string,
): Timesheet | null {
  const s = wf(state);
  s.timesheets ??= [];
  const at = new Date().toISOString();
  const existing = s.timesheets.find(
    (t) =>
      t.orgId === assignment.orgId &&
      t.status !== "returned" &&
      (t.assignmentId === assignment.id || (t.source === "roster" && t.shiftId === assignment.shiftId && t.employeeId === assignment.employeeId)),
  );
  if (existing?.consumedByPayRunId || existing?.reservedByPayRunId) return null;

  const employee = s.employees?.find((e) => e.id === assignment.employeeId);
  const wd = zonedParts(assignment.startsAt, shift.timezone).weekday;
  const earningsRate = wd === 5 ? "Saturday" : wd === 6 ? "Sunday" : "Ordinary hours";
  const endInPast = new Date(assignment.endsAt).getTime() <= Date.now();
  const status = endInPast ? ("submitted" as const) : ("draft" as const);
  const payload = {
    shiftId: shift.id,
    assignmentId: assignment.id,
    source: "roster" as const,
    earningsRate,
    workplaceLabel: shift.workplaceLabel,
    roleTitle: shift.roleTitle,
    timezone: shift.timezone,
    startsAt: assignment.startsAt,
    endsAt: assignment.endsAt,
    // Planned roster breaks are not evidence the break was taken, so they are not copied onto payable time.
    breaks: [],
    unpaidBreakMinutes: undefined as number | undefined,
    unrostered: false,
    status,
    approvedBy: undefined as string | undefined,
    returnReason: undefined as string | undefined,
    updatedAt: at,
  };

  if (existing) {
    Object.assign(existing, payload);
    existing.revision++;
    existing.version++;
    workforceAudit(assignment.orgId, actorId, "timesheet.synced_from_roster", existing.id, `${employee?.fullName ?? assignment.employeeId} ${assignment.startsAt}–${assignment.endsAt} → ${status}`);
    return existing;
  }

  const ts: Timesheet = {
    id: newId("tsh"),
    orgId: assignment.orgId,
    employeeId: assignment.employeeId,
    ...payload,
    revision: 1,
    submittedBy: actorId,
    version: 1,
    createdAt: at,
  };
  s.timesheets.unshift(ts);
  workforceAudit(assignment.orgId, actorId, "timesheet.from_roster", ts.id, `${employee?.fullName ?? assignment.employeeId} ${assignment.startsAt}–${assignment.endsAt} → ${status}`);
  return ts;
}

/** Void unconsumed roster timesheets when a shift is cancelled on the roster. */
export function voidRosterTimesheetsForShift(state: DemoState, orgId: string, shiftId: string, actorId: string, reason: string) {
  const s = wf(state);
  const at = new Date().toISOString();
  for (const t of s.timesheets ?? []) {
    if (t.orgId !== orgId || t.shiftId !== shiftId || t.source !== "roster") continue;
    if (t.consumedByPayRunId || t.reservedByPayRunId) continue;
    if (t.status === "returned") continue;
    t.status = "returned";
    t.returnReason = reason;
    t.updatedAt = at;
    t.version++;
    workforceAudit(orgId, actorId, "timesheet.voided_shift_cancelled", t.id, reason);
  }
}

export { notify };
