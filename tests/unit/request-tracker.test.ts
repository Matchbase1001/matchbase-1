import { describe, expect, it } from "vitest";
import type {
  AttendanceCorrection,
  Employee,
  ExtraHoursRequest,
  OnboardingTask,
  ShiftSwapRequest,
  Timesheet,
} from "@/lib/domain/workforce";
import {
  assembleRequestTracker,
  presentAttendanceCorrection,
  presentExtraHoursRequest,
  presentLeaveRequest,
  presentOnboardingReview,
  presentPayrollEnquiry,
  presentSwapRequest,
} from "@/lib/workforce/request-tracker";

const employee = (over: Partial<Employee> = {}): Employee =>
  ({
    id: "emp_1",
    orgId: "org_x",
    fullName: "Alex Worker",
    email: "alex@example.com",
    workplaceIds: ["wp_main"],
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
  }) as Employee;

describe("request tracker presentation", () => {
  it("presents leave vs absence with next action and withdraw flags", () => {
    const leave = presentLeaveRequest(
      {
        id: "leave_1",
        employeeId: "emp_1",
        kind: "annual",
        startsAt: "2026-11-10T00:00:00.000Z",
        endsAt: "2026-11-12T00:00:00.000Z",
        status: "pending",
      },
      employee(),
    );
    expect(leave.kind).toBe("leave");
    expect(leave.nextAction).toMatch(/Approve or decline/i);
    expect(leave.canWithdraw).toBe(true);
    expect(leave.responsibleLabel).toMatch(/Manager/);

    const absence = presentLeaveRequest(
      {
        id: "leave_2",
        employeeId: "emp_1",
        kind: "sick",
        startsAt: "2026-11-03T00:00:00.000Z",
        endsAt: "2026-11-03T08:00:00.000Z",
        status: "pending",
        reportedAbsence: true,
      },
      employee(),
    );
    expect(absence.kind).toBe("absence");
    expect(absence.nextAction).toMatch(/absence/i);
  });

  it("presents swap waiting on cover vs manager decide", () => {
    const base: ShiftSwapRequest = {
      id: "swap_1",
      orgId: "org_x",
      assignmentId: "asn_1",
      shiftId: "sh_1",
      fromEmployeeId: "emp_1",
      toEmployeeId: "emp_2",
      status: "requested",
      fromAssignmentVersion: 1,
      version: 1,
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-01T00:00:00.000Z",
    };
    const waiting = presentSwapRequest(base, {
      employeeName: (id) => (id === "emp_1" ? "Alex" : "Blake"),
    });
    expect(waiting.nextAction).toMatch(/Waiting for Blake/i);

    const openCover = presentSwapRequest({ ...base, toEmployeeId: undefined, status: "accepted" });
    expect(openCover.nextAction).toMatch(/Manager approve/i);
    expect(openCover.canWithdraw).toBe(true);
  });

  it("presents extra hours needing roster confirm after approve", () => {
    const row = presentExtraHoursRequest({
      id: "xhr_1",
      orgId: "org_x",
      employeeId: "emp_1",
      shiftId: "sh_1",
      status: "approved",
      decidedBy: "usr_m",
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-02T00:00:00.000Z",
    } satisfies ExtraHoursRequest);
    expect(row.nextAction).toMatch(/Confirm assignment/i);
    expect(row.canWithdraw).toBe(false);
  });

  it("presents correction and onboarding review without inventing approve", () => {
    const correction = presentAttendanceCorrection({
      id: "corr_1",
      orgId: "org_x",
      employeeId: "emp_1",
      reason: "Forgot clock-out",
      status: "pending",
      requestedBy: "usr_a",
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-01T00:00:00.000Z",
    } satisfies AttendanceCorrection);
    expect(correction.kind).toBe("attendance_correction");
    expect(correction.nextAction).toMatch(/Approve or reject/i);

    const task = presentOnboardingReview({
      id: "task_1",
      orgId: "org_x",
      employeeId: "emp_1",
      kind: "work_rights",
      label: "Work rights",
      status: "submitted",
      provenance: "employee",
      updatedAt: "2026-11-01T00:00:00.000Z",
    } satisfies OnboardingTask);
    expect(task.nextAction).toMatch(/Review submitted/i);
  });

  it("presents returned timesheet as payroll enquiry", () => {
    const row = presentPayrollEnquiry({
      id: "ts_1",
      orgId: "org_x",
      employeeId: "emp_1",
      workplaceLabel: "Main",
      roleTitle: "Barista",
      timezone: "Australia/Sydney",
      startsAt: "2026-11-01T22:00:00.000Z",
      endsAt: "2026-11-02T06:00:00.000Z",
      breaks: [],
      status: "returned",
      revision: 2,
      submittedBy: "usr_a",
      returnReason: "Break minutes look high",
      version: 2,
      createdAt: "2026-11-02T00:00:00.000Z",
      updatedAt: "2026-11-03T00:00:00.000Z",
    } satisfies Timesheet);
    expect(row.kind).toBe("payroll_enquiry");
    expect(row.decisionReason).toMatch(/Break minutes/);
    expect(row.nextAction).toMatch(/amend and resubmit/i);
  });

  it("assembles open workplace requests from domain SoT only", () => {
    const emp = employee({
      leave: [
        {
          id: "leave_open",
          employeeId: "emp_1",
          kind: "annual",
          startsAt: "2026-11-20T00:00:00.000Z",
          endsAt: "2026-11-21T00:00:00.000Z",
          status: "pending",
        },
        {
          id: "leave_done",
          employeeId: "emp_1",
          kind: "unpaid",
          startsAt: "2026-10-01T00:00:00.000Z",
          endsAt: "2026-10-02T00:00:00.000Z",
          status: "approved",
        },
      ],
    });
    const rows = assembleRequestTracker({
      orgId: "org_x",
      employees: [emp],
      extraHours: [
        {
          id: "xhr_open",
          orgId: "org_x",
          employeeId: "emp_1",
          shiftId: "sh_1",
          status: "pending",
          createdAt: "2026-11-04T00:00:00.000Z",
          updatedAt: "2026-11-04T00:00:00.000Z",
        },
      ],
      kinds: ["leave", "absence", "extra_hours"],
      openOnly: true,
    });
    expect(rows.map((r) => r.id).sort()).toEqual(["leave_open", "xhr_open"]);
    expect(rows.every((r) => r.subjectHref.length > 0)).toBe(true);
  });
});
