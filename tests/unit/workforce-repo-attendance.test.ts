import { beforeEach, describe, expect, it, vi } from "vitest";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import type { Employee } from "@/lib/domain/workforce";
import {
  __resetWorkforceRepoCacheForTests,
  getWorkforceRepo,
} from "@/server/db";
import { recordAttendanceEvent } from "@/server/actions/attendance";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => {
      jar.set(name, value);
    },
    delete: (name: string) => {
      jar.delete(name);
    },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("notFound");
  },
}));

const state = () => db() as DemoState;

function signInAs(userId: string, orgId?: string) {
  jar.set(
    SESSION_COOKIE,
    encodeSession({ uid: userId, org: orgId, exp: Math.floor(Date.now() / 1000) + 3600, at: Math.floor(Date.now() / 1000) }),
  );
}

function ensureAttendanceEmployee(): Employee {
  const s = state();
  s.employees ??= [];
  s.attendanceEvents ??= [];
  s.timesheets ??= [];
  const at = new Date().toISOString();
  if (!s.users.some((u) => u.id === "usr_attendance_repo_fixture")) {
    s.users.push({
      id: "usr_attendance_repo_fixture",
      email: "attendance.repo@northwind.demo",
      name: "Attendance Repo Fixture",
      createdAt: at,
      isDemo: true,
    });
  }
  const existing = s.employees.find((e) => e.id === "emp_attendance_repo_fixture");
  if (existing) {
    existing.status = "active";
    existing.userId = "usr_attendance_repo_fixture";
    existing.endDate = undefined;
    return existing;
  }
  const emp: Employee = {
    id: "emp_attendance_repo_fixture",
    orgId: "org_northwind",
    userId: "usr_attendance_repo_fixture",
    fullName: "Attendance Repo Fixture",
    email: "attendance.repo@northwind.demo",
    workplaceIds: ["wp_main"],
    roleTitle: "Barista",
    skills: [],
    qualifications: [],
    employmentTypes: ["casual"],
    startDate: "2026-01-01",
    status: "active",
    leave: [],
    version: 1,
    createdAt: at,
    updatedAt: at,
  };
  s.employees.unshift(emp);
  return emp;
}

beforeEach(() => {
  jar.clear();
  __resetWorkforceRepoCacheForTests();
  const s = state();
  s.attendanceEvents = (s.attendanceEvents ?? []).filter((e) => e.employeeId !== "emp_attendance_repo_fixture");
  s.timesheets = (s.timesheets ?? []).filter((t) => t.employeeId !== "emp_attendance_repo_fixture");
  ensureAttendanceEmployee();
});

describe("recordAttendanceEvent via getWorkforceRepo (demo)", () => {
  it("exercises getWorkforceRepo insertAttendanceEvent on clock_in", async () => {
    const emp = ensureAttendanceEmployee();
    signInAs(emp.userId!);

    const repo = getWorkforceRepo();
    const insertSpy = vi.spyOn(repo, "insertAttendanceEvent");
    const listSpy = vi.spyOn(repo, "listAttendanceEvents");

    const res = await recordAttendanceEvent({
      clientOpId: "op-repo-clock-in-001",
      kind: "clock_in",
      deviceAt: "2026-11-03T09:00:00.000Z",
      employmentId: emp.id,
    });

    expect(res.ok).toBe(true);
    if (!res.ok || !res.data) return;
    expect(listSpy).toHaveBeenCalled();
    expect(insertSpy).toHaveBeenCalled();
    expect(res.data.sessionState).toBe("clocked_in");

    const events = await getWorkforceRepo().listAttendanceEvents(emp.orgId, { employeeId: emp.id });
    expect(events.some((e) => e.clientOpId === "op-repo-clock-in-001" && e.kind === "clock_in")).toBe(true);

    insertSpy.mockRestore();
    listSpy.mockRestore();
  });

  it("is idempotent on clientOpId and still goes through the repo", async () => {
    const emp = ensureAttendanceEmployee();
    signInAs(emp.userId!);

    const first = await recordAttendanceEvent({
      clientOpId: "op-repo-idempotent-001",
      kind: "clock_in",
      deviceAt: "2026-11-03T09:00:00.000Z",
      employmentId: emp.id,
    });
    expect(first.ok).toBe(true);

    const second = await recordAttendanceEvent({
      clientOpId: "op-repo-idempotent-001",
      kind: "clock_in",
      deviceAt: "2026-11-03T09:00:01.000Z",
      employmentId: emp.id,
    });
    expect(second.ok).toBe(true);
    if (!second.ok || !first.ok || !second.data || !first.data) return;
    expect(second.data.idempotent).toBe(true);
    expect(second.data.eventId).toBe(first.data.eventId);

    const events = await getWorkforceRepo().listAttendanceEvents(emp.orgId, { employeeId: emp.id });
    expect(events.filter((e) => e.clientOpId === "op-repo-idempotent-001")).toHaveLength(1);
  });

  it("upserts a submitted timesheet via the repo on clock_out", async () => {
    const emp = ensureAttendanceEmployee();
    signInAs(emp.userId!);
    const s = state();
    const at = "2026-11-03T00:00:00.000Z";
    s.shiftDemands ??= [];
    s.shiftAssignments ??= [];
    if (!s.shiftDemands.some((d) => d.id === "shd_attendance_repo")) {
      s.shiftDemands.unshift({
        id: "shd_attendance_repo",
        orgId: emp.orgId,
        workplaceId: "wp_main",
        workplaceLabel: "Main",
        roleTitle: emp.roleTitle,
        requiredSkills: [],
        preferredSkills: [],
        requiredQualifications: [],
        startsAt: "2026-11-03T09:00:00.000Z",
        endsAt: "2026-11-03T17:00:00.000Z",
        timezone: "Australia/Sydney",
        requiredHeadcount: 1,
        breaks: [],
        status: "published",
        revision: 1,
        createdBy: "usr_maya",
        createdAt: at,
        updatedAt: at,
      });
    }
    if (!s.shiftAssignments.some((a) => a.id === "asg_attendance_repo")) {
      s.shiftAssignments.unshift({
        id: "asg_attendance_repo",
        orgId: emp.orgId,
        shiftId: "shd_attendance_repo",
        employeeId: emp.id,
        startsAt: "2026-11-03T09:00:00.000Z",
        endsAt: "2026-11-03T17:00:00.000Z",
        status: "confirmed",
        version: 1,
        createdAt: at,
        updatedAt: at,
      });
    }

    const repo = getWorkforceRepo();
    const upsertSpy = vi.spyOn(repo, "upsertTimesheet");

    await recordAttendanceEvent({
      clientOpId: "op-repo-out-in",
      kind: "clock_in",
      deviceAt: "2026-11-03T09:00:00.000Z",
      employmentId: emp.id,
      assignmentId: "asg_attendance_repo",
    });
    const out = await recordAttendanceEvent({
      clientOpId: "op-repo-out-out",
      kind: "clock_out",
      deviceAt: "2026-11-03T17:00:00.000Z",
      employmentId: emp.id,
      assignmentId: "asg_attendance_repo",
    });

    expect(out.ok).toBe(true);
    if (!out.ok || !out.data) return;
    expect(upsertSpy).toHaveBeenCalled();
    expect(out.data.timesheetId).toBeTruthy();

    const sheets = await getWorkforceRepo().listTimesheets(emp.orgId, { employeeId: emp.id });
    const ts = sheets.find((t) => t.id === out.data!.timesheetId);
    expect(ts?.source).toBe("attendance");
    expect(ts?.status).toBe("submitted");
    expect(ts?.assignmentId).toBe("asg_attendance_repo");

    upsertSpy.mockRestore();
  });

  it("merges attendance onto an existing roster timesheet for the same assignment", async () => {
    const emp = ensureAttendanceEmployee();
    signInAs(emp.userId!);
    const s = state();
    const at = "2026-11-03T00:00:00.000Z";
    s.shiftDemands ??= [];
    s.shiftAssignments ??= [];
    s.timesheets ??= [];
    if (!s.shiftDemands.some((d) => d.id === "shd_attendance_merge")) {
      s.shiftDemands.unshift({
        id: "shd_attendance_merge",
        orgId: emp.orgId,
        workplaceId: "wp_main",
        workplaceLabel: "Main",
        roleTitle: emp.roleTitle,
        requiredSkills: [],
        preferredSkills: [],
        requiredQualifications: [],
        startsAt: "2026-11-03T09:00:00.000Z",
        endsAt: "2026-11-03T17:00:00.000Z",
        timezone: "Australia/Sydney",
        requiredHeadcount: 1,
        breaks: [],
        status: "published",
        revision: 1,
        createdBy: "usr_maya",
        createdAt: at,
        updatedAt: at,
      });
    }
    if (!s.shiftAssignments.some((a) => a.id === "asg_attendance_merge")) {
      s.shiftAssignments.unshift({
        id: "asg_attendance_merge",
        orgId: emp.orgId,
        shiftId: "shd_attendance_merge",
        employeeId: emp.id,
        startsAt: "2026-11-03T09:00:00.000Z",
        endsAt: "2026-11-03T17:00:00.000Z",
        status: "confirmed",
        version: 1,
        createdAt: at,
        updatedAt: at,
      });
    }
    s.timesheets = s.timesheets.filter((t) => t.assignmentId !== "asg_attendance_merge");
    s.timesheets.unshift({
      id: "tsh_roster_merge",
      orgId: emp.orgId,
      employeeId: emp.id,
      shiftId: "shd_attendance_merge",
      assignmentId: "asg_attendance_merge",
      source: "roster",
      workplaceLabel: "Main",
      roleTitle: emp.roleTitle,
      timezone: "Australia/Sydney",
      startsAt: "2026-11-03T09:00:00.000Z",
      endsAt: "2026-11-03T17:00:00.000Z",
      breaks: [],
      status: "draft",
      revision: 1,
      submittedBy: "usr_maya",
      version: 1,
      createdAt: at,
      updatedAt: at,
    });

    await recordAttendanceEvent({
      clientOpId: "op-merge-in",
      kind: "clock_in",
      deviceAt: "2026-11-03T09:05:00.000Z",
      employmentId: emp.id,
      assignmentId: "asg_attendance_merge",
    });
    const out = await recordAttendanceEvent({
      clientOpId: "op-merge-out",
      kind: "clock_out",
      deviceAt: "2026-11-03T17:02:00.000Z",
      employmentId: emp.id,
      assignmentId: "asg_attendance_merge",
    });

    expect(out.ok).toBe(true);
    if (!out.ok || !out.data) return;
    expect(out.data.timesheetId).toBe("tsh_roster_merge");

    const sheets = await getWorkforceRepo().listTimesheets(emp.orgId, { employeeId: emp.id });
    const forAssignment = sheets.filter((t) => t.assignmentId === "asg_attendance_merge");
    expect(forAssignment).toHaveLength(1);
    expect(forAssignment[0]!.id).toBe("tsh_roster_merge");
    expect(forAssignment[0]!.source).toBe("roster");
    expect(forAssignment[0]!.status).toBe("submitted");
    expect(forAssignment[0]!.attendanceEventIds?.length).toBeGreaterThan(0);
  });
});

describe("WorkforceRepo payroll + offboarding helpers (demo)", () => {
  it("listActiveEmployeesForPayroll returns active (and ended-with-endDate) org employees", async () => {
    const repo = getWorkforceRepo();
    const active = await repo.listActiveEmployeesForPayroll("org_northwind");
    expect(active.length).toBeGreaterThan(0);
    expect(
      active.every(
        (e) => e.orgId === "org_northwind" && (e.status === "active" || (e.status === "ended" && !!e.endDate)),
      ),
    ).toBe(true);
  });

  it("clock-out retry completes timesheet when event already exists", async () => {
    const emp = ensureAttendanceEmployee();
    signInAs(emp.userId!);
    const s = state();
    s.attendanceEvents = (s.attendanceEvents ?? []).filter((e) => e.employeeId !== emp.id);
    s.timesheets = (s.timesheets ?? []).filter((t) => t.employeeId !== emp.id);

    await recordAttendanceEvent({
      clientOpId: "op-retry-in",
      kind: "clock_in",
      deviceAt: "2026-11-04T09:00:00.000Z",
      employmentId: emp.id,
    });

    // Simulate: clock_out event persisted but timesheet step never completed.
    const outOp = "op-retry-out-incomplete";
    const at = "2026-11-04T17:00:00.000Z";
    s.attendanceEvents!.unshift({
      id: "att_retry_out",
      orgId: emp.orgId,
      employeeId: emp.id,
      kind: "clock_out",
      clientOpId: outOp,
      deviceAt: at,
      serverReceivedAt: at,
      createdAt: at,
    });

    const beforeSheets = (s.timesheets ?? []).filter((t) => t.employeeId === emp.id).length;
    expect(beforeSheets).toBe(0);

    const retry = await recordAttendanceEvent({
      clientOpId: outOp,
      kind: "clock_out",
      deviceAt: at,
      employmentId: emp.id,
    });
    expect(retry.ok).toBe(true);
    if (!retry.ok || !retry.data) return;
    expect(retry.data.idempotent).toBe(true);
    expect(retry.data.timesheetId).toBeTruthy();
    expect(retry.data.eventId).toBe("att_retry_out");

    const events = (s.attendanceEvents ?? []).filter((e) => e.clientOpId === outOp);
    expect(events).toHaveLength(1);
    const sheets = await getWorkforceRepo().listTimesheets(emp.orgId, { employeeId: emp.id });
    expect(sheets.some((t) => t.id === retry.data!.timesheetId)).toBe(true);
  });

  it("offboarding case CRUD and revokeOrgMembership round-trip", async () => {
    const repo = getWorkforceRepo();
    const at = new Date().toISOString();
    const case_ = await repo.upsertOffboardingCase({
      id: "offb_repo_test",
      orgId: "org_northwind",
      employeeId: "emp_attendance_repo_fixture",
      status: "draft",
      effectiveEndDate: at.slice(0, 10),
      futureShiftsDisposition: "withdraw_future",
      checklist: {},
      startedBy: "usr_maya",
      version: 1,
      createdAt: at,
      updatedAt: at,
    });
    expect(case_.id).toBe("offb_repo_test");
    const loaded = await repo.getOffboardingCase("org_northwind", "offb_repo_test");
    expect(loaded?.status).toBe("draft");

    const s = state();
    s.members.push({
      id: "mem_revoke_test",
      orgId: "org_northwind",
      userId: "usr_attendance_repo_fixture",
      role: "hiring_manager",
      title: "Temp",
      assignedJobIds: [],
      joinedAt: at,
    });
    const revoked = await repo.revokeOrgMembership("org_northwind", "usr_attendance_repo_fixture");
    expect(revoked.revoked).toBe(true);
    expect(s.members.some((m) => m.userId === "usr_attendance_repo_fixture")).toBe(false);
  });
});
