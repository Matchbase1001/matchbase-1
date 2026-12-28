import { describe, expect, it } from "vitest";
import type { Employee, ShiftAssignment, ShiftDemand } from "@/lib/domain/workforce";
import { buildScheduleWeekModel, weekDayColumns } from "@/lib/workforce/schedule-week";
import { zonedTimeToUtc } from "@/lib/workforce/intervals";

const TZ = "Australia/Sydney";
const WEEK = "2026-11-02"; // Monday

function emp(partial: Partial<Employee> & Pick<Employee, "id" | "fullName">): Employee {
  return {
    orgId: "org_1",
    email: `${partial.id}@example.com`,
    workplaceIds: ["wp_main"],
    roleTitle: "Retail",
    skills: [],
    qualifications: [],
    employmentTypes: ["casual"],
    startDate: "2026-01-01",
    status: "active",
    leave: [],
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

function shift(partial: Partial<ShiftDemand> & Pick<ShiftDemand, "id" | "startsAt" | "endsAt">): ShiftDemand {
  return {
    orgId: "org_1",
    workplaceId: "wp_main",
    workplaceLabel: "Main St",
    roleTitle: "Retail Team Member",
    requiredSkills: [],
    preferredSkills: [],
    requiredQualifications: [],
    timezone: TZ,
    requiredHeadcount: 2,
    breaks: [],
    status: "published",
    revision: 1,
    createdBy: "u1",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

describe("buildScheduleWeekModel", () => {
  it("builds employee×day cells and an unfilled lane", () => {
    const monday = zonedTimeToUtc(WEEK, 9 * 60, TZ).toISOString();
    const mondayEnd = zonedTimeToUtc(WEEK, 17 * 60, TZ).toISOString();
    const s1 = shift({ id: "shf_1", startsAt: monday, endsAt: mondayEnd, requiredHeadcount: 2 });
    const alice = emp({ id: "emp_a", fullName: "Alice", hourlyRateCents: 3200, employmentTypes: ["part_time"] });
    const bob = emp({ id: "emp_b", fullName: "Bob" });
    const assignment: ShiftAssignment = {
      id: "asg_1",
      orgId: "org_1",
      shiftId: "shf_1",
      employeeId: "emp_a",
      startsAt: monday,
      endsAt: mondayEnd,
      status: "confirmed",
      version: 1,
      createdAt: monday,
      updatedAt: monday,
    };

    const model = buildScheduleWeekModel({
      weekMonday: WEEK,
      employees: [alice, bob],
      gapRows: [{ shift: s1, gaps: [{ missing: 1 }], uncoveredWorkerMinutes: 480 }],
      assignments: [assignment],
    });

    expect(weekDayColumns(WEEK)).toHaveLength(7);
    expect(model.employees).toHaveLength(2);
    expect(model.employees[0]!.employmentLabel).toBe("Part-time");
    expect(model.employees[0]!.cells[WEEK]).toHaveLength(1);
    expect(model.employees[0]!.cells[WEEK]![0]!.status).toBe("confirmed");
    expect(model.openLane[WEEK]).toHaveLength(1);
    expect(model.openLane[WEEK]![0]!.status).toBe("unfilled");
    expect(model.labor.estimatedCents).toBe(Math.round((8 * 60 * 3200) / 60));
    expect(model.labor.missingRates).toBe(0);
  });

  it("warns when assigned people lack hourly rates", () => {
    const monday = zonedTimeToUtc(WEEK, 9 * 60, TZ).toISOString();
    const mondayEnd = zonedTimeToUtc(WEEK, 13 * 60, TZ).toISOString();
    const s1 = shift({ id: "shf_2", startsAt: monday, endsAt: mondayEnd });
    const bob = emp({ id: "emp_b", fullName: "Bob" });
    const assignment: ShiftAssignment = {
      id: "asg_2",
      orgId: "org_1",
      shiftId: "shf_2",
      employeeId: "emp_b",
      startsAt: monday,
      endsAt: mondayEnd,
      status: "proposed",
      version: 1,
      createdAt: monday,
      updatedAt: monday,
    };

    const model = buildScheduleWeekModel({
      weekMonday: WEEK,
      employees: [bob],
      gapRows: [{ shift: s1, gaps: [] }],
      assignments: [assignment],
    });

    expect(model.labor.estimatedCents).toBe(0);
    expect(model.labor.missingRates).toBe(1);
    expect(model.labor.unratedMinutes).toBe(4 * 60);
  });

  it("filters by role and employee search", () => {
    const monday = zonedTimeToUtc(WEEK, 9 * 60, TZ).toISOString();
    const mondayEnd = zonedTimeToUtc(WEEK, 17 * 60, TZ).toISOString();
    const s1 = shift({ id: "shf_3", startsAt: monday, endsAt: mondayEnd, roleTitle: "Supervisor" });
    const alice = emp({ id: "emp_a", fullName: "Alice Nguyen", roleTitle: "Supervisor" });
    const bob = emp({ id: "emp_b", fullName: "Bob Lee", roleTitle: "Retail" });
    const assignment: ShiftAssignment = {
      id: "asg_3",
      orgId: "org_1",
      shiftId: "shf_3",
      employeeId: "emp_a",
      startsAt: monday,
      endsAt: mondayEnd,
      status: "accepted",
      version: 1,
      createdAt: monday,
      updatedAt: monday,
    };

    const byRole = buildScheduleWeekModel({
      weekMonday: WEEK,
      employees: [alice, bob],
      gapRows: [{ shift: s1, gaps: [] }],
      assignments: [assignment],
      filters: { role: "Supervisor" },
    });
    expect(byRole.employees.map((e) => e.id)).toEqual(["emp_a"]);

    const byQ = buildScheduleWeekModel({
      weekMonday: WEEK,
      employees: [alice, bob],
      gapRows: [{ shift: s1, gaps: [] }],
      assignments: [assignment],
      filters: { q: "lee" },
    });
    expect(byQ.employees.map((e) => e.id)).toEqual(["emp_b"]);
  });
});

describe("role filter", () => {
  it("matches an employee's own role and keeps all of their shifts", () => {
    const start = zonedTimeToUtc(WEEK, 9 * 60, TZ).toISOString();
    const end = zonedTimeToUtc(WEEK, 17 * 60, TZ).toISOString();
    const s1 = shift({ id: "shf_1", startsAt: start, endsAt: end, requiredHeadcount: 1 });
    const mia = emp({ id: "emp_m", fullName: "Mia", roleTitle: "Manager" });
    const sam = emp({ id: "emp_s", fullName: "Sam", roleTitle: "Sales assistant" });
    const a: ShiftAssignment = { id: "asg_m", orgId: "org_1", shiftId: "shf_1", employeeId: "emp_m", startsAt: start, endsAt: end, status: "confirmed", version: 1, createdAt: start, updatedAt: start };
    const model = buildScheduleWeekModel({
      weekMonday: WEEK,
      employees: [mia, sam],
      gapRows: [{ shift: s1, gaps: [], uncoveredWorkerMinutes: 0 }],
      assignments: [a],
      filters: { role: "manager" },
    });
    expect(model.employees.map((e) => e.fullName)).toEqual(["Mia"]);
    expect(model.employees[0]!.cells[WEEK]).toHaveLength(1);
  });
});
