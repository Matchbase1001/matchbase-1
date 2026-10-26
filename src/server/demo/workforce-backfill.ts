import { emptyAvailability } from "@/lib/domain/time";
import { nextWeekdayDate, zonedTimeToUtc } from "@/lib/workforce/intervals";
import { ensureDemoSuperPaymentHistory } from "@/lib/payroll/super-batches";
import { consolidateDuplicateEmployees } from "./employee-dedupe";
import type { DemoState } from "./state";

export const WF = {
  shiftSaturday: "wf_shift_saturday",
  ava: "wf_emp_ava",
  ben: "wf_emp_ben",
  schedule: "wf_schedule_weekly",
} as const;

function satAvailability(start: number, end: number) {
  const av = emptyAvailability("Australia/Sydney");
  av.days.sat = { status: "available", blocks: [{ start, end }] };
  return av;
}

/**
 * Adds workforce collections to saved demo data without reseeding, plus the
 * deterministic Saturday scenario for Northwind (idempotent by fixed IDs):
 * needs 3 on Saturday 09:00–17:00 Sydney, Ava covers fully, Ben 09:00–13:00.
 */
export function ensureWorkforce(state: DemoState, now: Date = new Date()): DemoState {
  state.employees ??= [];
  state.shiftDemands ??= [];
  state.shiftAssignments ??= [];
  state.recruitmentRequests ??= [];
  state.offers ??= [];
  state.contracts ??= [];
  state.onboardingTasks ??= [];
  state.payrollProfiles ??= [];
  state.paySchedules ??= [];
  state.payrollHandoffs ??= [];
  state.timesheets ??= [];
  state.payRuns ??= [];
  state.payslips ??= [];
  state.abaExports ??= [];
  state.outboxEvents ??= [];
  state.employmentInvitations ??= [];

  consolidateDuplicateEmployees(state);
  // Call after collections exist; function is declared below (hoisted).
  void seedDemoSuperBatches(state);

  const orgId = "org_northwind";
  if (!state.organisations.some((o) => o.id === orgId)) return state;
  if (!state.paySchedules.some((s) => s.id === WF.schedule)) {
    state.paySchedules.push({ id: WF.schedule, orgId, label: "Weekly (synthetic demo)", frequency: "weekly", payDay: "Friday" });
  }
  const date = nextWeekdayDate(now, 5, "Australia/Sydney"); // Saturday
  const startsAt = zonedTimeToUtc(date, 9 * 60, "Australia/Sydney").toISOString();
  const endsAt = zonedTimeToUtc(date, 17 * 60, "Australia/Sydney").toISOString();
  const at = now.toISOString();
  if (!state.employees.some((e) => e.id === WF.ava)) {
    state.employees.push({
      id: WF.ava, orgId, fullName: "Ava Nguyen", email: "ava.nguyen@northwind.demo", workplaceIds: ["wp_northwind_sydney"],
      roleTitle: "Retail Team Member", skills: ["Customer service", "Point of sale"], qualifications: [{ name: "RSA", expiresAt: "2027-06-30", source: "evidence_uploaded" }],
      employmentTypes: ["part_time"], startDate: "2026-01-05", status: "active", availability: satAvailability(540, 1020), leave: [],
      maxWeeklyHours: 38, rulesVerified: true, version: 1, createdAt: at, updatedAt: at,
    });
  }
  if (!state.employees.some((e) => e.id === WF.ben)) {
    state.employees.push({
      id: WF.ben, orgId, fullName: "Ben Carter", email: "ben.carter@northwind.demo", workplaceIds: ["wp_northwind_sydney"],
      roleTitle: "Retail Team Member", skills: ["Customer service"], qualifications: [],
      employmentTypes: ["casual"], startDate: "2026-02-02", status: "active", availability: satAvailability(540, 780), leave: [],
      maxWeeklyHours: 30, rulesVerified: true, version: 1, createdAt: at, updatedAt: at,
    });
  }
  if (!state.shiftDemands.some((s) => s.id === WF.shiftSaturday)) {
    state.shiftDemands.push({
      id: WF.shiftSaturday, orgId, workplaceId: "wp_northwind_sydney", workplaceLabel: "Sydney CBD", roleTitle: "Retail Team Member",
      requiredSkills: ["Customer service"], preferredSkills: ["Visual merchandising"], requiredQualifications: [],
      startsAt, endsAt, timezone: "Australia/Sydney", requiredHeadcount: 3, breaks: [], status: "published", revision: 1,
      createdBy: "usr_maya", createdAt: at, updatedAt: at,
    });
    state.shiftAssignments.push(
      { id: "wf_asn_ava_sat", orgId, shiftId: WF.shiftSaturday, employeeId: WF.ava, startsAt, endsAt, status: "confirmed", version: 1, createdAt: at, updatedAt: at },
      { id: "wf_asn_ben_sat", orgId, shiftId: WF.shiftSaturday, employeeId: WF.ben, startsAt, endsAt: zonedTimeToUtc(date, 13 * 60, "Australia/Sydney").toISOString(), status: "confirmed", version: 1, createdAt: at, updatedAt: at },
    );
  }
  return state;
}

export function needsWorkforce(state: DemoState): boolean {
  return !state.employees || !state.shiftDemands;
}

/** Seeds Automatic Super paid + unpaid batches per org that has employees but no super history. */
export function seedDemoSuperBatches(state: DemoState): boolean {
  state.payRuns ??= [];
  const byOrg = new Map<string, string[]>();
  for (const e of state.employees ?? []) {
    if (e.status === "ended" || e.status === "inactive") continue;
    const list = byOrg.get(e.orgId) ?? [];
    list.push(e.id);
    byOrg.set(e.orgId, list);
  }
  const orgs = [...byOrg.entries()].map(([orgId, employeeIds]) => ({
    orgId,
    employeeIds,
    payScheduleId: (state.paySchedules ?? []).find((s) => s.orgId === orgId)?.id,
  }));
  return ensureDemoSuperPaymentHistory(state.payRuns, orgs);
}
