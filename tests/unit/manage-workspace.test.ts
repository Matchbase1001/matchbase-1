import { describe, expect, it } from "vitest";
import {
  employeeInManageWorkspace,
  payRunInPayrollScope,
  payrollEmployeesForScope,
  payrollScopeOf,
  resolveManageWorkspace,
  timezoneForLocation,
} from "@/lib/workforce/manage-workspace";

describe("manage workspace", () => {
  it("asks for a workspace when the company has none", () => {
    expect(resolveManageWorkspace([], "wp_1").needsCreate).toBe(true);
  });

  it("selects the remembered workspace and falls back to the first", () => {
    const workplaces = [
      { id: "melb", label: "Melbourne" },
      { id: "syd", label: "Sydney" },
    ];
    expect(resolveManageWorkspace(workplaces, "syd").workplace?.id).toBe("syd");
    expect(resolveManageWorkspace(workplaces, "missing").workplace?.id).toBe("melb");
  });

  it("keeps Melbourne staff out of Sydney", () => {
    expect(employeeInManageWorkspace({ workplaceIds: ["melb"] }, "syd")).toBe(false);
    expect(employeeInManageWorkspace({ workplaceIds: ["syd"] }, "syd")).toBe(true);
  });

  it("defaults payroll to company-wide and can switch to a workspace", () => {
    expect(payrollScopeOf(undefined)).toBe("company");
    const people = [{ workplaceIds: ["melb"] }, { workplaceIds: ["syd"] }];
    expect(payrollEmployeesForScope(people, "company", "melb")).toHaveLength(2);
    expect(payrollEmployeesForScope(people, "workspace", "melb")).toEqual([{ workplaceIds: ["melb"] }]);
    const employees = [
      { id: "emp_melb", workplaceIds: ["melb"] },
      { id: "emp_syd", workplaceIds: ["syd"] },
    ];
    expect(payRunInPayrollScope({ workplaceId: "melb", linesByEmployee: [{ employeeId: "emp_melb" }] }, employees, "workspace", "syd")).toBe(false);
    expect(payRunInPayrollScope({ linesByEmployee: [{ employeeId: "emp_melb" }, { employeeId: "emp_syd" }] }, employees, "company", "melb")).toBe(true);
  });

  it("picks a timezone from the city", () => {
    expect(timezoneForLocation("Melbourne, VIC")).toBe("Australia/Melbourne");
    expect(timezoneForLocation("Sydney CBD")).toBe("Australia/Sydney");
  });
});
