import { describe, expect, it } from "vitest";
import type { ClassificationChange, Employee, ShiftAssignment, ShiftDemand } from "@/lib/domain/workforce";
import { appendClassificationChange, rateOnDate } from "@/lib/workforce/pay-rate";
import { parseTimesheetReviewQuery } from "@/lib/workforce/timesheet-review";
import { canReadWorkplaceRequests, searchWorkplaceRecords } from "@/lib/workforce/workplace-search";
import { assignmentInsideDemand, shiftedAssignmentWindow } from "@/lib/workforce/shift-move";
import { buildScheduleWeekModel } from "@/lib/workforce/schedule-week";

function employee(overrides: Partial<Employee> & Pick<Employee, "id" | "fullName" | "workplaceIds">): Employee {
  return {
    orgId: "org_a",
    email: "person@example.com",
    roleTitle: "Retail Team Member",
    employmentTypes: ["part_time"],
    startDate: "2026-01-01",
    status: "active",
    skills: [],
    qualifications: [],
    leave: [],
    teamAccess: "user",
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  } as Employee;
}

describe("workplace search authorisation", () => {
  const workplaces = [{ id: "wp_syd", label: "Sydney HQ" }];
  const ava = employee({ id: "emp_ava", fullName: "Ava Nguyen", workplaceIds: ["wp_syd"], hourlyRateCents: 3200 });
  const other = employee({ id: "emp_other", fullName: "Other Person", orgId: "org_b", workplaceIds: ["wp_syd"] });

  it("omits people when the viewer cannot open the directory", () => {
    const result = searchWorkplaceRecords({
      query: "Ava",
      orgId: "org_a",
      access: { canViewPeople: false, canViewRoster: true, canViewRequests: true, locations: "all" },
      employees: [ava, other],
      workplaces,
      shifts: [],
      swaps: [],
      extraHours: [],
      corrections: [],
    });
    expect(result.people).toEqual([]);
    expect(JSON.stringify(result)).not.toContain("3200");
    expect(JSON.stringify(result)).not.toContain("emp_other");
  });

  it("returns a permitted person without their wage", () => {
    const result = searchWorkplaceRecords({
      query: "Ava",
      orgId: "org_a",
      access: { canViewPeople: true, canViewRoster: false, canViewRequests: false, locations: "all" },
      employees: [ava],
      workplaces,
      shifts: [],
      swaps: [],
      extraHours: [],
      corrections: [],
    });
    expect(result.people).toHaveLength(1);
    expect(result.people[0]?.href).toBe("/employer/employees/emp_ava");
    expect(result.shifts).toEqual([]);
    expect(JSON.stringify(result)).not.toContain("3200");
  });

  it("does not return a same-named person from another organisation", () => {
    const twin = employee({ id: "emp_twin", fullName: "Ava Nguyen", orgId: "org_b", workplaceIds: ["wp_syd"] });
    const result = searchWorkplaceRecords({
      query: "Ava",
      orgId: "org_a",
      access: { canViewPeople: true, canViewRoster: false, canViewRequests: false, locations: "all" },
      employees: [ava, twin],
      workplaces,
      shifts: [],
      swaps: [],
      extraHours: [],
      corrections: [],
    });
    expect(result.people.map((person) => person.id)).toEqual(["emp_ava"]);
  });

  it("does not treat hiring approval as workplace request access", () => {
    expect(
      canReadWorkplaceRequests({
        rosterView: false,
        rosterEdit: false,
        onboardingReview: false,
        payrollView: false,
        timesheetsApprove: false,
      }),
    ).toBe(false);
    expect(
      canReadWorkplaceRequests({
        rosterView: true,
        rosterEdit: false,
        onboardingReview: false,
        payrollView: false,
        timesheetsApprove: false,
      }),
    ).toBe(true);
  });
});

describe("future arrangement policy", () => {
  const change: ClassificationChange = {
    id: "cls_future",
    idempotencyKey: "confirm:emp:2026-12-01:retail_level_1:fixed_agreed:3200::",
    effectiveFrom: "2026-12-01",
    classificationId: "retail_level_1",
    employmentCategory: "part_time",
    shiftwork: false,
    instrumentKind: "modern_award",
    awardCode: "MA000004",
    policy: { kind: "fixed_agreed", agreedHourlyCents: 3200 },
    reason: "Starts later",
    status: "approved",
    createdAt: "2026-11-01T00:00:00.000Z",
    createdBy: "usr",
  };

  it("keeps the saved amount and does not apply it early", () => {
    const before = rateOnDate({ confirmation: null, policy: null, changes: [change], entries: [], onDate: "2026-11-08" });
    const onDate = rateOnDate({ confirmation: null, policy: null, changes: [change], entries: [], onDate: "2026-12-01" });
    expect(before.contractualHourlyCents).toBeNull();
    expect(onDate.contractualHourlyCents).toBe(3200);
  });

  it("rejects the same key when the amount changed", () => {
    const stored = appendClassificationChange(undefined, change);
    const conflict = appendClassificationChange(stored.changes, {
      ...change,
      policy: { kind: "fixed_agreed", agreedHourlyCents: 4100 },
    });
    expect(conflict.conflict).toBe(true);
    expect(conflict.changes[0]?.policy.agreedHourlyCents).toBe(3200);
  });
});

describe("timesheet review aliases", () => {
  it("treats a submitted bookmark as the pending queue", () => {
    expect(parseTimesheetReviewQuery({ status: "submitted" }).status).toBe("pending");
  });
});

describe("shift move", () => {
  it("moves a full-shift assignment onto the new day", () => {
    const next = shiftedAssignmentWindow(
      { startsAt: "2026-11-08T22:00:00.000Z", endsAt: "2026-11-09T06:00:00.000Z" },
      { startsAt: "2026-11-08T22:00:00.000Z", endsAt: "2026-11-09T06:00:00.000Z" },
      { startsAt: "2026-11-09T22:00:00.000Z", endsAt: "2026-11-10T06:00:00.000Z" },
    );
    expect(next.startsAt).toBe("2026-11-09T22:00:00.000Z");
    expect(next.endsAt).toBe("2026-11-10T06:00:00.000Z");
  });

  it("does not treat a shortened shift as still covering a later partial assignment", () => {
    const partial = { startsAt: "2026-11-09T02:00:00.000Z", endsAt: "2026-11-09T06:00:00.000Z" };
    const previous = { startsAt: "2026-11-08T22:00:00.000Z", endsAt: "2026-11-09T06:00:00.000Z" };
    const nextShift = { startsAt: "2026-11-08T22:00:00.000Z", endsAt: "2026-11-09T01:00:00.000Z" };
    const moved = shiftedAssignmentWindow(partial, previous, nextShift);
    expect(assignmentInsideDemand(moved, nextShift)).toBe(false);
  });
});

describe("unresolved award cost", () => {
  it("does not turn a missing catalogue rate into a finished estimate", () => {
    const person = employee({
      id: "emp_ava",
      fullName: "Ava Nguyen",
      workplaceIds: ["wp_syd"],
      hourlyRateCents: 3000,
      contractPolicy: { kind: "award_minimum" },
      instrumentConfirmation: {
        kind: "modern_award",
        awardCode: "MA000004",
        classificationId: "retail_level_1",
        employmentCategory: "part_time",
        shiftwork: false,
        effectiveFrom: "2026-01-01",
        reviewStatus: "confirmed",
      },
    });
    const shift = {
      id: "sh_1",
      orgId: "org_a",
      workplaceId: "wp_syd",
      workplaceLabel: "Sydney HQ",
      roleTitle: "Retail Team Member",
      requiredSkills: [],
      preferredSkills: [],
      requiredQualifications: [],
      startsAt: "2026-11-08T22:00:00.000Z",
      endsAt: "2026-11-09T06:00:00.000Z",
      timezone: "Australia/Sydney",
      requiredHeadcount: 1,
      breaks: [],
      status: "published",
      revision: 1,
      createdBy: "usr",
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-01T00:00:00.000Z",
    } as ShiftDemand;
    const assignment = {
      id: "asn_1",
      orgId: "org_a",
      shiftId: "sh_1",
      employeeId: "emp_ava",
      startsAt: shift.startsAt,
      endsAt: shift.endsAt,
      status: "confirmed",
      version: 1,
      createdAt: shift.createdAt,
      updatedAt: shift.updatedAt,
    } as ShiftAssignment;
    const model = buildScheduleWeekModel({
      weekMonday: "2026-11-09",
      employees: [person],
      assignments: [assignment],
      gapRows: [{ shift, gaps: [] }],
    });
    expect(model.labor.estimatedCents).toBe(0);
    expect(model.labor.missingRates).toBe(1);
  });
});
