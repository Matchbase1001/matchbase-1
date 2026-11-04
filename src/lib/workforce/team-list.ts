import type { Employee } from "@/lib/domain/workforce";
import { employmentStatusLabel, isFormerEmployment, isGettingStartedEmployment } from "@/lib/workforce/employment-lifecycle";

/** Primary My Team directory filters (employment lifecycle). */
export type TeamListTab = "active" | "onboarding" | "former";

/** Backend moveTeamMembers destinations (access + archive). */
export type TeamMoveDestination = "users" | "admins" | "archived";

export function splitEmployeeName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0]!, lastName: "" };
  return { firstName: parts[0]!, lastName: parts.slice(1).join(" ") };
}

export function isArchivedEmployee(e: Employee): boolean {
  return isFormerEmployment(e.status);
}

export function employeeInTeamTab(e: Employee, tab: TeamListTab): boolean {
  if (tab === "former") return isFormerEmployment(e.status);
  if (isFormerEmployment(e.status)) return false;
  if (tab === "onboarding") return isGettingStartedEmployment(e.status);
  // Active directory: currently working (not onboarding / pending).
  return e.status === "active";
}

export function filterTeamEmployees(
  employees: Employee[],
  tab: TeamListTab,
  query: string,
  workplaceId?: string | null,
): Employee[] {
  const q = query.trim().toLowerCase();
  return employees
    .filter((e) => employeeInTeamTab(e, tab))
    .filter((e) => {
      if (!workplaceId) return true;
      // Unassigned people still appear when filtering a location so they can be assigned.
      if (!e.workplaceIds.length) return true;
      return e.workplaceIds.includes(workplaceId);
    })
    .filter((e) => {
      if (!q) return true;
      return [e.fullName, e.email, e.roleTitle, e.kioskCode, employmentStatusLabel(e.status)].some((v) => v?.toLowerCase().includes(q));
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

export function employmentTypeLabel(types: string[]): string {
  const t = types[0];
  if (!t) return "—";
  return t.replaceAll("_", " ");
}

export function workplaceLabelsForEmployee(workplaceIds: string[], workplaces: { id: string; label: string }[]): string {
  if (!workplaceIds.length) return "—";
  const byId = new Map(workplaces.map((w) => [w.id, w.label]));
  const labels = workplaceIds.map((id) => byId.get(id) ?? id).filter(Boolean);
  return labels.length ? labels.join(", ") : "—";
}

/** Parse list tab from URL; maps legacy users/admins/archived. */
export function parseTeamListTab(raw: string | null | undefined): TeamListTab {
  if (raw === "onboarding") return "onboarding";
  if (raw === "former" || raw === "archived") return "former";
  // Legacy access tabs land on Active directory.
  if (raw === "admins" || raw === "users") return "active";
  return "active";
}

export const TEAM_DETAIL_TABS = [
  { id: "employment", label: "Employment" },
  { id: "history", label: "History" },
  { id: "time_off", label: "Time off" },
  { id: "notes", label: "Notes", requiresPayroll: true },
  { id: "forms", label: "Forms" },
  { id: "availability", label: "Availability" },
  { id: "payslips", label: "Payslips", requiresPayroll: true },
] as const;

export type TeamDetailTabId = (typeof TEAM_DETAIL_TABS)[number]["id"];

const LEGACY_DETAIL_TABS: Record<string, TeamDetailTabId> = {
  activity: "history",
  timeline: "history",
};

export function isTeamDetailTabId(v: string | undefined): v is TeamDetailTabId {
  return !!v && TEAM_DETAIL_TABS.some((t) => t.id === v);
}

export function resolveTeamDetailTab(v: string | undefined): TeamDetailTabId {
  if (v && v in LEGACY_DETAIL_TABS) return LEGACY_DETAIL_TABS[v]!;
  if (v && TEAM_DETAIL_TABS.some((t) => t.id === v)) return v as TeamDetailTabId;
  return "employment";
}

/** Tabs visible for the viewer; payroll-sensitive tabs need payroll:view (or manage_data). */
export function visibleTeamDetailTabs(canViewPayroll: boolean) {
  return TEAM_DETAIL_TABS.filter((t) => !("requiresPayroll" in t && t.requiresPayroll) || canViewPayroll);
}
