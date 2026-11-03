import { describe, expect, it } from "vitest";
import type { Timesheet } from "@/lib/domain/workforce";
import {
  findOpenTimesheetForAssignment,
  isSalariedArrangement,
  mergeAttendanceOntoTimesheet,
  payableInputsEqual,
  resolvePayArrangement,
} from "@/lib/workforce/payable-time";

function sheet(partial: Partial<Timesheet> & Pick<Timesheet, "id" | "assignmentId" | "source" | "status">): Timesheet {
  return {
    orgId: "org_a",
    employeeId: "emp_a",
    workplaceLabel: "Main",
    roleTitle: "Barista",
    timezone: "Australia/Sydney",
    startsAt: "2026-11-03T09:00:00.000Z",
    endsAt: "2026-11-03T17:00:00.000Z",
    breaks: [],
    revision: 1,
    submittedBy: "usr_a",
    version: 1,
    createdAt: "2026-11-03T09:00:00.000Z",
    updatedAt: "2026-11-03T09:00:00.000Z",
    ...partial,
  };
}

describe("payable time canonical model", () => {
  it("finds an open roster timesheet for an assignment regardless of source", () => {
    const roster = sheet({ id: "t1", assignmentId: "asg_1", source: "roster", status: "draft" });
    const attendance = sheet({ id: "t2", assignmentId: "asg_2", source: "attendance", status: "submitted" });
    expect(findOpenTimesheetForAssignment([roster, attendance], { employeeId: "emp_a", assignmentId: "asg_1" })?.id).toBe("t1");
  });

  it("ignores returned or consumed timesheets when selecting the open row", () => {
    const returned = sheet({ id: "t1", assignmentId: "asg_1", source: "roster", status: "returned" });
    const consumed = sheet({
      id: "t2",
      assignmentId: "asg_1",
      source: "roster",
      status: "approved",
      consumedByPayRunId: "pay_1",
    });
    expect(findOpenTimesheetForAssignment([returned, consumed], { employeeId: "emp_a", assignmentId: "asg_1" })).toBeUndefined();
  });

  it("merges attendance onto a roster timesheet without creating a second payable identity", () => {
    const roster = sheet({ id: "t1", assignmentId: "asg_1", source: "roster", status: "draft" });
    const merged = mergeAttendanceOntoTimesheet(roster, {
      startsAt: "2026-11-03T09:05:00.000Z",
      endsAt: "2026-11-03T17:02:00.000Z",
      breaks: [],
      unpaidBreakMinutes: 30,
      attendanceEventIds: ["att_1", "att_2"],
      actorId: "usr_a",
      now: "2026-11-03T17:03:00.000Z",
      source: "attendance",
    });
    expect(merged.outcome).toBe("updated");
    expect(merged.timesheet.id).toBe("t1");
    expect(merged.timesheet.source).toBe("roster");
    expect(merged.timesheet.status).toBe("submitted");
    expect(merged.timesheet.attendanceEventIds).toEqual(["att_1", "att_2"]);
    expect(merged.timesheet.startsAt).toBe("2026-11-03T09:05:00.000Z");
  });

  it("revokes approval when finish time changes on an approved unfinalised timesheet", () => {
    const approved = sheet({
      id: "t1",
      assignmentId: "asg_1",
      source: "roster",
      status: "approved",
      approvedBy: "usr_manager",
      endsAt: "2026-11-03T17:00:00.000Z",
    });
    const merged = mergeAttendanceOntoTimesheet(approved, {
      startsAt: approved.startsAt,
      endsAt: "2026-11-03T19:00:00.000Z",
      breaks: [],
      attendanceEventIds: ["att_in", "att_out"],
      actorId: "usr_a",
      now: "2026-11-03T19:01:00.000Z",
    });
    expect(merged.outcome).toBe("approval_revoked");
    expect(merged.timesheet.status).toBe("submitted");
    expect(merged.timesheet.approvedBy).toBeUndefined();
    expect(merged.timesheet.endsAt).toBe("2026-11-03T19:00:00.000Z");
    expect(merged.timesheet.lastApprovalSnapshot?.approvedBy).toBe("usr_manager");
    expect(merged.timesheet.lastApprovalSnapshot?.endsAt).toBe("2026-11-03T17:00:00.000Z");
  });

  it("revokes approval when unpaid breaks change", () => {
    const approved = sheet({
      id: "t1",
      assignmentId: "asg_1",
      source: "attendance",
      status: "approved",
      approvedBy: "usr_manager",
      unpaidBreakMinutes: 30,
    });
    const merged = mergeAttendanceOntoTimesheet(approved, {
      startsAt: approved.startsAt,
      endsAt: approved.endsAt,
      breaks: [],
      unpaidBreakMinutes: 60,
      attendanceEventIds: ["a1"],
      actorId: "usr_a",
      now: "2026-11-03T18:00:00.000Z",
    });
    expect(merged.outcome).toBe("approval_revoked");
    expect(merged.timesheet.unpaidBreakMinutes).toBe(60);
  });

  it("promotes draft roster timesheet to submitted when exact-match clock evidence is attached", () => {
    const roster = sheet({
      id: "t1",
      assignmentId: "asg_1",
      source: "roster",
      status: "draft",
      startsAt: "2026-11-03T09:00:00.000Z",
      endsAt: "2026-11-03T17:00:00.000Z",
      unpaidBreakMinutes: 30,
    });
    const merged = mergeAttendanceOntoTimesheet(roster, {
      startsAt: roster.startsAt,
      endsAt: roster.endsAt,
      breaks: roster.breaks,
      unpaidBreakMinutes: roster.unpaidBreakMinutes,
      attendanceEventIds: ["att_in", "att_out"],
      actorId: "usr_a",
      now: "2026-11-03T17:01:00.000Z",
      source: "attendance",
    });
    expect(merged.outcome).toBe("updated");
    expect(merged.timesheet.status).toBe("submitted");
    expect(merged.timesheet.submittedBy).toBe("usr_a");
    expect(merged.timesheet.source).toBe("roster");
    expect(payableInputsEqual(roster, merged.timesheet)).toBe(true);
    expect(merged.timesheet.attendanceEventIds).toEqual(["att_in", "att_out"]);
  });

  it("does not revoke approval when only attendance evidence ids are attached", () => {
    const approved = sheet({
      id: "t1",
      assignmentId: "asg_1",
      source: "roster",
      status: "approved",
      approvedBy: "usr_manager",
      attendanceEventIds: ["att_in"],
    });
    const merged = mergeAttendanceOntoTimesheet(approved, {
      startsAt: approved.startsAt,
      endsAt: approved.endsAt,
      breaks: approved.breaks,
      unpaidBreakMinutes: approved.unpaidBreakMinutes,
      attendanceEventIds: ["att_in", "att_out"],
      actorId: "usr_a",
      now: "2026-11-03T18:00:00.000Z",
    });
    expect(merged.outcome).toBe("unchanged_evidence");
    expect(merged.timesheet.status).toBe("approved");
    expect(merged.timesheet.approvedBy).toBe("usr_manager");
    expect(payableInputsEqual(approved, merged.timesheet)).toBe(true);
  });

  it("blocks mutation of consumed/finalised timesheets", () => {
    const consumed = sheet({
      id: "t1",
      assignmentId: "asg_1",
      source: "attendance",
      status: "approved",
      consumedByPayRunId: "pay_1",
      approvedBy: "usr_manager",
    });
    const merged = mergeAttendanceOntoTimesheet(consumed, {
      startsAt: consumed.startsAt,
      endsAt: "2026-11-03T19:00:00.000Z",
      breaks: [],
      attendanceEventIds: ["x"],
      actorId: "usr_a",
      now: "2026-11-03T19:01:00.000Z",
    });
    expect(merged.outcome).toBe("blocked_consumed");
    expect(merged.timesheet.endsAt).toBe(consumed.endsAt);
    expect(merged.timesheet.status).toBe("approved");
  });

  it("applies changes to reserved timesheets and clears reservation for draft invalidation", () => {
    const reserved = sheet({
      id: "t1",
      assignmentId: "asg_1",
      source: "roster",
      status: "approved",
      approvedBy: "usr_manager",
      reservedByPayRunId: "pay_draft",
    });
    const merged = mergeAttendanceOntoTimesheet(reserved, {
      startsAt: reserved.startsAt,
      endsAt: "2026-11-03T19:00:00.000Z",
      breaks: [],
      attendanceEventIds: ["a"],
      actorId: "usr_a",
      now: "2026-11-03T19:01:00.000Z",
    });
    expect(merged.outcome).toBe("approval_revoked");
    expect(merged.invalidatedPayRunId).toBe("pay_draft");
    expect(merged.timesheet.reservedByPayRunId).toBeUndefined();
    expect(merged.timesheet.status).toBe("submitted");
  });
});

describe("pay arrangement", () => {
  it("never infers salaried solely from a missing hourly rate", () => {
    expect(resolvePayArrangement({ employmentTypes: ["full_time"] })).toBeUndefined();
    expect(isSalariedArrangement(resolvePayArrangement({ employmentTypes: ["full_time"] }))).toBe(false);
  });

  it("honours explicit payArrangement and salaryCentsWeekly", () => {
    expect(resolvePayArrangement({ payArrangement: "salaried", salaryCentsWeekly: 120_000 })).toBe("salaried");
    expect(resolvePayArrangement({ salaryCentsWeekly: 99_000 })).toBe("salaried");
    expect(isSalariedArrangement("salary_and_overtime")).toBe(true);
  });
});
