import { describe, expect, it } from "vitest";
import type { Employee } from "@/lib/domain/workforce";
import {
  TEAM_DETAIL_TABS,
  filterTeamEmployees,
  visibleTeamDetailTabs,
  workplaceLabelsForEmployee,
} from "@/lib/workforce/team-list";

function emp(partial: Partial<Employee> & Pick<Employee, "id" | "fullName" | "workplaceIds" | "status">): Employee {
  return {
    orgId: "org_1",
    email: `${partial.id}@example.com`,
    roleTitle: "Retail",
    skills: [],
    qualifications: [],
    employmentTypes: ["casual"],
    startDate: "2026-01-01",
    leave: [],
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

describe("My Team location filter", () => {
  const people = [
    emp({ id: "a", fullName: "Ada", workplaceIds: ["wp_north"], status: "active" }),
    emp({ id: "b", fullName: "Bea", workplaceIds: ["wp_south"], status: "active" }),
    emp({ id: "c", fullName: "Cara", workplaceIds: [], status: "active" }),
  ];

  it("filters by workplace and keeps unassigned people visible", () => {
    const rows = filterTeamEmployees(people, "active", "", "wp_north");
    expect(rows.map((r) => r.id)).toEqual(["a", "c"]);
  });

  it("labels assigned workplaces", () => {
    expect(
      workplaceLabelsForEmployee(["wp_north", "wp_south"], [
        { id: "wp_north", label: "North" },
        { id: "wp_south", label: "South" },
      ]),
    ).toBe("North, South");
  });
});

describe("team member Availability tab", () => {
  it("places Availability between Forms and Payslips", () => {
    const ids = TEAM_DETAIL_TABS.map((t) => t.id);
    expect(ids.indexOf("forms")).toBeLessThan(ids.indexOf("availability"));
    expect(ids.indexOf("availability")).toBeLessThan(ids.indexOf("payslips"));
  });

  it("keeps Availability visible without payroll permission", () => {
    expect(visibleTeamDetailTabs(false).some((t) => t.id === "availability")).toBe(true);
    expect(visibleTeamDetailTabs(false).some((t) => t.id === "payslips")).toBe(false);
  });
});
