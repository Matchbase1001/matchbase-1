import { describe, expect, it } from "vitest";
import type { Timesheet } from "@/lib/domain/workforce";
import {
  findOpenTimesheetForAssignment,
  isSalariedArrangement,
  mergeAttendanceOntoTimesheet,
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
    expect(merged.id).toBe("t1");
    expect(merged.source).toBe("roster");
    expect(merged.status).toBe("submitted");
    expect(merged.attendanceEventIds).toEqual(["att_1", "att_2"]);
    expect(merged.startsAt).toBe("2026-11-03T09:05:00.000Z");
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
