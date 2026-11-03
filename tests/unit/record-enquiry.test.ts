import { describe, expect, it } from "vitest";
import { FULL_ACCESS_PERMISSIONS } from "@/lib/access/permissions";
import type { OrgMember, PermissionSet } from "@/lib/domain/types";
import type {
  AttendanceCorrection,
  Employee,
  PayRun,
  Payslip,
  ShiftAssignment,
  ShiftDemand,
  Timesheet,
} from "@/lib/domain/workforce";
import {
  chooseEnquiryRecipient,
  resolveRecordEnquiry,
  type EnquiryActor,
  type RecordEnquiryState,
} from "@/lib/workforce/record-enquiry";

const ORG = "org_test";
const EMP_ID = "emp_sam";
const EMP_USER = "usr_sam";
const MGR_APPROVE = "usr_priya";
const MGR_PAYROLL = "usr_maya";
const MGR_ROSTER = "usr_daniel";
const STRANGER = "usr_stranger";

function employee(over: Partial<Employee> = {}): Employee {
  return {
    id: EMP_ID,
    orgId: ORG,
    userId: EMP_USER,
    fullName: "Sam Worker",
    email: "sam@test.demo",
    workplaceIds: ["wp_1"],
    roleTitle: "Barista",
    skills: [],
    qualifications: [],
    employmentTypes: ["casual"],
    startDate: "2026-01-01",
    status: "active",
    leave: [],
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}

function member(userId: string, setId: string): OrgMember {
  return {
    id: `mem_${userId}`,
    orgId: ORG,
    userId,
    role: "hiring_manager",
    title: "",
    assignedJobIds: [],
    permissionSetId: setId,
    joinedAt: "2026-01-01T00:00:00.000Z",
  };
}

function set(id: string, name: string, permissions: PermissionSet["permissions"]): PermissionSet {
  return {
    id,
    orgId: ORG,
    name,
    description: "",
    level: "enhanced",
    permissions,
    assignedJobsOnly: false,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

const timesheet: Timesheet = {
  id: "ts_1",
  orgId: ORG,
  employeeId: EMP_ID,
  workplaceLabel: "Pitt Street",
  roleTitle: "Barista",
  timezone: "Australia/Sydney",
  startsAt: "2026-11-01T22:00:00.000Z",
  endsAt: "2026-11-02T06:00:00.000Z",
  breaks: [],
  status: "submitted",
  revision: 1,
  submittedBy: EMP_USER,
  source: "roster",
  version: 1,
  createdAt: "2026-11-02T07:00:00.000Z",
  updatedAt: "2026-11-02T07:00:00.000Z",
};

const shift: ShiftDemand = {
  id: "sh_1",
  orgId: ORG,
  workplaceId: "wp_1",
  workplaceLabel: "Pitt Street",
  roleTitle: "Barista",
  requiredSkills: [],
  preferredSkills: [],
  requiredQualifications: [],
  startsAt: "2026-11-01T22:00:00.000Z",
  endsAt: "2026-11-02T06:00:00.000Z",
  timezone: "Australia/Sydney",
  requiredHeadcount: 1,
  breaks: [],
  status: "published",
  revision: 1,
  createdBy: MGR_ROSTER,
  createdAt: "2026-10-28T00:00:00.000Z",
  updatedAt: "2026-10-28T00:00:00.000Z",
};

const assignment: ShiftAssignment = {
  id: "as_1",
  orgId: ORG,
  shiftId: "sh_1",
  employeeId: EMP_ID,
  startsAt: shift.startsAt,
  endsAt: shift.endsAt,
  status: "confirmed",
  version: 1,
  createdAt: shift.createdAt,
  updatedAt: shift.updatedAt,
};

const payRun: PayRun = {
  id: "pr_1",
  orgId: ORG,
  periodStartsAt: "2026-10-27",
  periodEndsAt: "2026-11-02",
  payDate: "2026-11-05",
  status: "finalised",
  synthetic: true,
  rulePackId: "demo",
  inputSnapshot: [],
  linesByEmployee: [
    { employeeId: EMP_ID, lines: [], grossCents: 100_000, taxCents: 20_000, superCents: 11_000, netCents: 80_000 },
  ],
  totals: { grossCents: 100_000, taxCents: 20_000, superCents: 11_000, netCents: 80_000 },
  version: 1,
  createdAt: "2026-11-03T00:00:00.000Z",
  updatedAt: "2026-11-03T00:00:00.000Z",
};

const payslip: Payslip = {
  id: "ps_1",
  orgId: ORG,
  payRunId: "pr_1",
  employeeId: EMP_ID,
  synthetic: true,
  lines: [],
  grossCents: 100_000,
  taxCents: 20_000,
  superCents: 11_000,
  netCents: 80_000,
  createdAt: "2026-11-03T00:00:00.000Z",
};

const correction: AttendanceCorrection = {
  id: "ac_1",
  orgId: ORG,
  employeeId: EMP_ID,
  reason: "Forgot to clock out",
  proposedStartsAt: "2026-11-01T22:00:00.000Z",
  proposedEndsAt: "2026-11-02T06:30:00.000Z",
  status: "pending",
  requestedBy: EMP_USER,
  createdAt: "2026-11-02T08:00:00.000Z",
  updatedAt: "2026-11-02T08:00:00.000Z",
};

function baseState(): RecordEnquiryState {
  return {
    employees: [employee()],
    timesheets: [timesheet],
    shiftDemands: [shift],
    shiftAssignments: [assignment],
    payslips: [payslip],
    payRuns: [payRun],
    attendanceCorrections: [correction],
    members: [
      member(MGR_APPROVE, "ps_ts"),
      member(MGR_PAYROLL, "ps_pay"),
      member(MGR_ROSTER, "ps_roster"),
    ],
    permissionSets: [
      set("ps_ts", "Timesheet approver", ["timesheets:approve", "employees:view"]),
      set("ps_pay", "Payroll", ["payroll:view", "payroll:approve", "employees:view"]),
      set("ps_roster", "Roster", ["roster:view", "roster:edit", "employees:view"]),
    ],
    users: [
      { id: EMP_USER, name: "Sam Worker" },
      { id: MGR_APPROVE, name: "Priya Manager" },
      { id: MGR_PAYROLL, name: "Maya Payroll" },
      { id: MGR_ROSTER, name: "Daniel Roster" },
    ],
  };
}

function employerActor(over: Partial<EnquiryActor> = {}): EnquiryActor {
  return {
    userId: MGR_APPROVE,
    side: "employer",
    orgId: ORG,
    permissions: ["timesheets:approve", "employees:view"],
    isOrgMember: true,
    ...over,
  };
}

function employeeActor(over: Partial<EnquiryActor> = {}): EnquiryActor {
  return {
    userId: EMP_USER,
    side: "employee",
    orgId: ORG,
    permissions: [],
    isOrgMember: false,
    ...over,
  };
}

describe("resolveRecordEnquiry", () => {
  it("resolves a timesheet the manager can access and routes DM to the employee", () => {
    const result = resolveRecordEnquiry({
      state: baseState(),
      actor: employerActor(),
      about: "timesheet",
      aboutId: "ts_1",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.card.about).toBe("timesheet");
    expect(result.card.statusLabel).toBe("submitted");
    expect(result.card.details.some((d) => d.includes("h"))).toBe(true);
    expect(result.card.openRecordHref).toContain("/employer/payroll/timesheets/");
    expect(result.preferOpenUserId).toBe(EMP_USER);
    expect(result.recipient?.reason).toBe("subject_employee");
    expect(result.card.netPayLabel).toBeUndefined();
  });

  it("lets the subject employee open their timesheet and routes to a timesheet approver", () => {
    const result = resolveRecordEnquiry({
      state: baseState(),
      actor: employeeActor(),
      about: "timesheet",
      aboutId: "ts_1",
      employmentId: EMP_ID,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.preferOpenUserId).toBe(MGR_APPROVE);
    expect(result.recipient?.reason).toBe("timesheet_approver");
    expect(result.card.openRecordHref).toContain("view=timesheets");
    expect(result.card.returnHref).toContain(EMP_ID);
  });

  it("denies strangers and members without the right permission", () => {
    const missing = resolveRecordEnquiry({
      state: baseState(),
      actor: employerActor(),
      about: "timesheet",
      aboutId: "ts_missing",
    });
    expect(missing).toEqual({ ok: false, reason: "not_found", about: "timesheet", aboutId: "ts_missing" });

    const stranger = resolveRecordEnquiry({
      state: baseState(),
      actor: { userId: STRANGER, side: "employee", permissions: [], isOrgMember: false },
      about: "timesheet",
      aboutId: "ts_1",
    });
    expect(stranger.ok).toBe(false);
    if (stranger.ok) return;
    expect(stranger.reason).toBe("forbidden");

    const recruiterOnly = resolveRecordEnquiry({
      state: baseState(),
      actor: employerActor({
        userId: "usr_recruiter",
        permissions: ["applications:view", "jobs:edit"],
      }),
      about: "timesheet",
      aboutId: "ts_1",
    });
    expect(recruiterOnly.ok).toBe(false);
    if (recruiterOnly.ok) return;
    expect(recruiterOnly.reason).toBe("forbidden");
  });

  it("hides payslip net pay unless the viewer has payroll:view", () => {
    const withPay = resolveRecordEnquiry({
      state: baseState(),
      actor: employerActor({
        userId: MGR_PAYROLL,
        permissions: ["payroll:view", "employees:view"],
      }),
      about: "payslip",
      aboutId: "ps_1",
    });
    expect(withPay.ok).toBe(true);
    if (!withPay.ok) return;
    expect(withPay.card.netPayLabel).toMatch(/\$/);
    expect(withPay.card.details.join(" ")).not.toMatch(/TFN|BSB|account/i);

    const timesheetMgr = resolveRecordEnquiry({
      state: baseState(),
      actor: employerActor({ permissions: ["timesheets:approve", "employees:view"] }),
      about: "payslip",
      aboutId: "ps_1",
    });
    expect(timesheetMgr.ok).toBe(false);

    const selfNoPayrollPerm = resolveRecordEnquiry({
      state: baseState(),
      actor: employeeActor(),
      about: "payslip",
      aboutId: "ps_1",
      employmentId: EMP_ID,
    });
    expect(selfNoPayrollPerm.ok).toBe(true);
    if (!selfNoPayrollPerm.ok) return;
    // Own payslip is visible, but chat card still omits net without payroll:view.
    expect(selfNoPayrollPerm.card.netPayLabel).toBeUndefined();
    expect(selfNoPayrollPerm.preferOpenUserId).toBe(MGR_PAYROLL);
    expect(selfNoPayrollPerm.recipient?.reason).toBe("payroll_viewer");
  });

  it("resolves shifts by demand or assignment id and picks a roster viewer for employees", () => {
    const byDemand = resolveRecordEnquiry({
      state: baseState(),
      actor: employerActor({
        userId: MGR_ROSTER,
        permissions: ["roster:view", "roster:edit"],
      }),
      about: "shift",
      aboutId: "sh_1",
    });
    expect(byDemand.ok).toBe(true);
    if (!byDemand.ok) return;
    expect(byDemand.preferOpenUserId).toBe(EMP_USER);

    const byAssignment = resolveRecordEnquiry({
      state: baseState(),
      actor: employeeActor(),
      about: "shift",
      aboutId: "as_1",
      employmentId: EMP_ID,
    });
    expect(byAssignment.ok).toBe(true);
    if (!byAssignment.ok) return;
    expect(byAssignment.card.about).toBe("shift");
    expect(byAssignment.preferOpenUserId).toBe(MGR_ROSTER);
    expect(byAssignment.recipient?.reason).toBe("roster_viewer");
  });

  it("resolves corrections without leaking into approval actions", () => {
    const result = resolveRecordEnquiry({
      state: baseState(),
      actor: employeeActor(),
      about: "correction",
      aboutId: "ac_1",
      employmentId: EMP_ID,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.card.statusLabel).toBe("pending");
    expect(result.card.details[0]).toContain("Forgot to clock out");
    expect(result.card.openRecordHref).toContain("view=time");
    expect(result.preferOpenUserId).toBe(MGR_APPROVE);
  });

  it("rejects invalid about params", () => {
    expect(resolveRecordEnquiry({ state: baseState(), actor: employerActor(), about: "invoice", aboutId: "x" })).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(resolveRecordEnquiry({ state: baseState(), actor: employerActor(), about: "timesheet", aboutId: "" })).toEqual({
      ok: false,
      reason: "invalid",
    });
  });
});

describe("chooseEnquiryRecipient", () => {
  it("prefers the subject employee when a manager asks", () => {
    const r = chooseEnquiryRecipient(baseState(), employerActor(), "timesheet", employee());
    expect(r).toEqual({ userId: EMP_USER, name: "Sam Worker", reason: "subject_employee" });
  });

  it("falls back to any org manager when no specialist permission exists", () => {
    const state = baseState();
    state.permissionSets = [set("ps_ts", "Timesheet approver", ["employees:view"])];
    state.members = [member(MGR_APPROVE, "ps_ts")];
    const r = chooseEnquiryRecipient(state, employeeActor(), "timesheet", employee());
    expect(r?.reason).toBe("org_manager");
    expect(r?.userId).toBe(MGR_APPROVE);
  });

  it("skips the actor when selecting a manager", () => {
    const onlySelf = baseState();
    onlySelf.members = [member(EMP_USER, "ps_owner")];
    onlySelf.permissionSets = [set("ps_owner", "Owner", FULL_ACCESS_PERMISSIONS)];
    // Employee is also somehow a member with full access — still no other recipient.
    const r = chooseEnquiryRecipient(onlySelf, employeeActor(), "payslip", employee());
    expect(r).toBeUndefined();
  });
});
