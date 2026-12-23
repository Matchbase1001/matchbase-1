import type { Organisation, Workplace } from "@/lib/domain/types";
import type { Employee } from "@/lib/domain/workforce";
import { AUSTRALIAN_REGIONS } from "@/lib/jobs/details";

export const MANAGE_WORKSPACE_COOKIE = "mf-manage-workspace";

export type PayrollScope = "company" | "workspace";

export function payrollScopeOf(settings: Organisation["settings"] | undefined): PayrollScope {
  return settings?.payrollScope === "workspace" ? "workspace" : "company";
}

export function timezoneForLocation(location: string): string {
  const value = location.trim().toLowerCase();
  const hit = AUSTRALIAN_REGIONS.find(
    (region) => value.includes(region.city.toLowerCase()) || value.includes(region.state.toLowerCase()),
  );
  if (!hit) return "Australia/Sydney";
  if (hit.city === "Melbourne" || hit.city === "Geelong") return "Australia/Melbourne";
  if (hit.city === "Brisbane" || hit.city === "Gold Coast" || hit.city === "Townsville" || hit.city === "Cairns") return "Australia/Brisbane";
  if (hit.city === "Perth") return "Australia/Perth";
  if (hit.city === "Adelaide") return "Australia/Adelaide";
  if (hit.city === "Hobart" || hit.city === "Launceston") return "Australia/Hobart";
  if (hit.city === "Darwin") return "Australia/Darwin";
  return "Australia/Sydney";
}

export function resolveManageWorkspace(
  workplaces: readonly Workplace[] | undefined,
  requestedId?: string | null,
): { workplace: Workplace | null; workplaces: Workplace[]; needsCreate: boolean } {
  const list = [...(workplaces ?? [])];
  if (!list.length) return { workplace: null, workplaces: list, needsCreate: true };
  const requested = requestedId ? list.find((item) => item.id === requestedId) : undefined;
  return { workplace: requested ?? list[0]!, workplaces: list, needsCreate: false };
}

/** People in the selected workspace. Unassigned legacy records stay visible so they can be placed. */
export function employeeInManageWorkspace(employee: Pick<Employee, "workplaceIds">, workplaceId: string | null | undefined): boolean {
  if (!workplaceId) return true;
  if (!employee.workplaceIds.length) return true;
  return employee.workplaceIds.includes(workplaceId);
}

export function filterEmployeesForWorkspace<T extends Pick<Employee, "workplaceIds">>(employees: readonly T[], workplaceId: string | null | undefined): T[] {
  return employees.filter((employee) => employeeInManageWorkspace(employee, workplaceId));
}

export function payrollEmployeesForScope<T extends Pick<Employee, "workplaceIds">>(
  employees: readonly T[],
  scope: PayrollScope,
  workplaceId: string | null | undefined,
): T[] {
  if (scope !== "workspace") return [...employees];
  return filterEmployeesForWorkspace(employees, workplaceId);
}

export function payRunInPayrollScope(
  run: { workplaceId?: string; linesByEmployee: readonly { employeeId: string }[] },
  employees: readonly Pick<Employee, "id" | "workplaceIds">[],
  scope: PayrollScope,
  workplaceId: string | null | undefined,
): boolean {
  if (scope !== "workspace" || !workplaceId) return true;
  if (run.workplaceId) return run.workplaceId === workplaceId;
  const byId = new Map(employees.map((employee) => [employee.id, employee]));
  return run.linesByEmployee.every((line) => {
    const employee = byId.get(line.employeeId);
    return employee ? employeeInManageWorkspace(employee, workplaceId) : false;
  });
}

export function workplaceIsComplete(workplace: Workplace): boolean {
  return Boolean(workplace.label.trim() && workplace.location?.trim() && workplace.timezone?.trim() && workplace.industry);
}
