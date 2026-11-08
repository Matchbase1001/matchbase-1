import { describe, expect, it } from "vitest";
import type { ClassificationChange, Employee } from "@/lib/domain/workforce";
import { appendClassificationChange, rateOnDate } from "@/lib/workforce/pay-rate";
import { parseTimesheetReviewQuery } from "@/lib/workforce/timesheet-review";
import { searchWorkplaceRecords } from "@/lib/workforce/workplace-search";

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
