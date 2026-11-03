import { describe, expect, it } from "vitest";
import {
  describeEffectiveAccess,
  ROLE_PERMISSIONS,
  WORKPLACE_MANAGER_PERMISSIONS,
} from "@/lib/access/permissions";
import { canViewEmployeeTab } from "@/lib/payroll/employee-tabs";

describe("role allowlists — view is not write", () => {
  it("hiring managers cannot approve timesheets or edit employees", () => {
    expect(ROLE_PERMISSIONS.hiring_manager).not.toContain("timesheets:approve");
    expect(ROLE_PERMISSIONS.hiring_manager).not.toContain("employees:edit");
    expect(ROLE_PERMISSIONS.hiring_manager).not.toContain("employees:offboard");
    expect(ROLE_PERMISSIONS.hiring_manager).not.toContain("payroll:view");
    expect(ROLE_PERMISSIONS.hiring_manager).toContain("employees:view");
  });

  it("recruiters do not get roster edit, timesheets, or payroll", () => {
    expect(ROLE_PERMISSIONS.recruiter).not.toContain("roster:edit");
    expect(ROLE_PERMISSIONS.recruiter).not.toContain("roster:publish");
    expect(ROLE_PERMISSIONS.recruiter).not.toContain("timesheets:create");
    expect(ROLE_PERMISSIONS.recruiter).not.toContain("timesheets:approve");
    expect(ROLE_PERMISSIONS.recruiter).not.toContain("payroll:view");
    expect(ROLE_PERMISSIONS.recruiter).not.toContain("employees:edit");
    expect(ROLE_PERMISSIONS.recruiter).toContain("offers:issue");
    expect(ROLE_PERMISSIONS.recruiter).toContain("marketplace:invite");
  });

  it("workplace manager drafts roster but does not publish or offboard by default", () => {
    expect(WORKPLACE_MANAGER_PERMISSIONS).toContain("roster:edit");
    expect(WORKPLACE_MANAGER_PERMISSIONS).not.toContain("roster:publish");
    expect(WORKPLACE_MANAGER_PERMISSIONS).not.toContain("employees:offboard");
    expect(WORKPLACE_MANAGER_PERMISSIONS).not.toContain("payroll:approve");
    expect(WORKPLACE_MANAGER_PERMISSIONS).toContain("requests:approve");
  });

  it("effective access preview distinguishes publish and payroll", () => {
    const preview = describeEffectiveAccess(WORKPLACE_MANAGER_PERMISSIONS);
    expect(preview.can.some((l) => /Draft schedules/i.test(l))).toBe(true);
    expect(preview.cannot).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Publish roster/i),
        expect.stringMatching(/Approve payroll/i),
        expect.stringMatching(/End employment/i),
        expect.stringMatching(/Manage access/i),
      ]),
    );
  });
});

describe("payroll employee tab visibility", () => {
  const canOf = (...perms: string[]) => (p: string) => perms.includes(p);

  it("employees:view alone cannot open payroll tabs", () => {
    const can = canOf("employees:view");
    expect(canViewEmployeeTab(can, "details")).toBe(true);
    expect(canViewEmployeeTab(can, "employment")).toBe(true);
    expect(canViewEmployeeTab(can, "leave")).toBe(true);
    expect(canViewEmployeeTab(can, "taxes")).toBe(false);
    expect(canViewEmployeeTab(can, "bank")).toBe(false);
    expect(canViewEmployeeTab(can, "payslips")).toBe(false);
    expect(canViewEmployeeTab(can, "notes")).toBe(false);
  });

  it("payroll:view opens pay tabs", () => {
    const can = canOf("payroll:view");
    expect(canViewEmployeeTab(can, "details")).toBe(true);
    expect(canViewEmployeeTab(can, "taxes")).toBe(true);
    expect(canViewEmployeeTab(can, "bank")).toBe(true);
  });
});
