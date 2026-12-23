import { describe, expect, it } from "vitest";
import { consolidateDuplicateEmployees } from "@/server/demo/employee-dedupe";
import type { DemoState } from "@/server/demo/state";
import type { Employee } from "@/lib/domain/workforce";

function employee(partial: Partial<Employee> & Pick<Employee, "id" | "workplaceIds">): Employee {
  return {
    orgId: "org_1",
    fullName: "Alex Chen",
    email: "alex@example.com",
    roleTitle: "Team member",
    skills: [],
    qualifications: [],
    employmentTypes: ["casual"],
    startDate: "2026-01-01",
    status: "onboarding",
    leave: [],
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

describe("employee dedupe", () => {
  it("keeps the same person in two workspaces", () => {
    const state = {
      employees: [
        employee({ id: "emp_melb", workplaceIds: ["wp_melb"] }),
        employee({ id: "emp_syd", workplaceIds: ["wp_syd"] }),
      ],
    } as DemoState;
    expect(consolidateDuplicateEmployees(state)).toBe(0);
    expect(state.employees).toHaveLength(2);
  });

  it("still collapses duplicate cards in the same workspace", () => {
    const state = {
      employees: [
        employee({ id: "emp_a", workplaceIds: ["wp_melb"], candidateId: "cand_1" }),
        employee({ id: "emp_b", workplaceIds: ["wp_melb"] }),
      ],
    } as DemoState;
    expect(consolidateDuplicateEmployees(state)).toBe(1);
    expect(state.employees).toHaveLength(1);
    expect(state.employees?.[0]?.id).toBe("emp_a");
  });
});
