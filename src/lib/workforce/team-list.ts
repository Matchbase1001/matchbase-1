import type { Employee } from "@/lib/domain/workforce";

export type TeamListTab = "users" | "admins" | "archived";

export function splitEmployeeName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0]!, lastName: "" };
  return { firstName: parts[0]!, lastName: parts.slice(1).join(" ") };
}

export function isArchivedEmployee(e: Employee): boolean {
  return e.status === "ended" || e.status === "inactive";
}

export function employeeInTeamTab(e: Employee, tab: TeamListTab): boolean {
  if (tab === "archived") return isArchivedEmployee(e);
  if (isArchivedEmployee(e)) return false;
  if (tab === "admins") return e.teamAccess === "admin";
  return e.teamAccess !== "admin";
}

export function filterTeamEmployees(employees: Employee[], tab: TeamListTab, query: string): Employee[] {
  const q = query.trim().toLowerCase();
  return employees
    .filter((e) => employeeInTeamTab(e, tab))
    .filter((e) => {
      if (!q) return true;
      return [e.fullName, e.email, e.roleTitle, e.kioskCode].some((v) => v?.toLowerCase().includes(q));
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export function tenureLabel(startDate: string, now = new Date()): string | null {
  const start = new Date(startDate);
  if (Number.isNaN(start.getTime())) return null;
  const months = Math.max(0, (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth()));
  if (months < 1) return "new";
  if (months < 12) return `${months}mo`;
  const years = Math.floor(months / 12);
  const rem = months % 12;
  return rem ? `${years}y ${rem}mo` : `${years}y`;
}

export function formatTeamDate(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso.length <= 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-AU", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export const TEAM_DETAIL_TABS = [
  { id: "employment", label: "Employment" },
  { id: "activity", label: "Activity" },
  { id: "time_off", label: "Time off" },
  { id: "notes", label: "Notes" },
  { id: "forms", label: "Forms" },
  { id: "timeline", label: "Timeline" },
  { id: "payslips", label: "Payslips" },
] as const;

export type TeamDetailTabId = (typeof TEAM_DETAIL_TABS)[number]["id"];

export function isTeamDetailTabId(v: string | undefined): v is TeamDetailTabId {
  return TEAM_DETAIL_TABS.some((t) => t.id === v);
}
