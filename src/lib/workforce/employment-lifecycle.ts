import type { Employee, EmployeeStatus, LeaveRecord } from "@/lib/domain/workforce";

/** Invited / onboarding only — never ended or inactive. */
export function isGettingStartedEmployment(status: EmployeeStatus): boolean {
  return status === "pending" || status === "onboarding";
}

export function isFormerEmployment(status: EmployeeStatus): boolean {
  return status === "ended" || status === "inactive";
}

/** Approved onto the workspace. Onboarding people stay in Onboarding until Make active. */
export function isApprovedTeamMember(status: EmployeeStatus): boolean {
  return status === "active";
}

/** Schedule accept, clocking, and new team messaging stay off until Make active, and after employment ends. */
export function canUseActiveWorkplaceActions(status: EmployeeStatus): boolean {
  return isApprovedTeamMember(status);
}

export function employmentStatusLabel(status: EmployeeStatus): string {
  switch (status) {
    case "pending":
      return "Pending";
    case "onboarding":
      return "Onboarding";
    case "active":
      return "Active";
    case "inactive":
      return "Inactive";
    case "ended":
      return "Ended";
    default:
      return String(status).replaceAll("_", " ");
  }
}

/** True when the employee has approved leave covering `now`. */
export function isOnApprovedLeave(leave: LeaveRecord[] | undefined, now = new Date()): boolean {
  if (!leave?.length) return false;
  const t = now.getTime();
  return leave.some((l) => l.status === "approved" && new Date(l.startsAt).getTime() <= t && new Date(l.endsAt).getTime() >= t);
}

/** Multi-employment picker label, e.g. "Barista · Northwind · Active · from 2026-01-01". */
export function formatEmploymentPickerLabel(input: {
  roleTitle: string;
  orgName: string;
  status: EmployeeStatus;
  startDate: string;
  endDate?: string;
}): string {
  const status = employmentStatusLabel(input.status);
  const from = input.startDate.slice(0, 10);
  if (isFormerEmployment(input.status) && input.endDate) {
    return `${input.roleTitle} · ${input.orgName} · ${status} · ${from} → ${input.endDate.slice(0, 10)}`;
  }
  return `${input.roleTitle} · ${input.orgName} · ${status} · from ${from}`;
}

export type MyJobLifecycleCopy = {
  gettingStarted: boolean;
  former: boolean;
  onLeave: boolean;
  title: string;
  description: string;
  heroEyebrow: string;
  heroTitle: string;
  heroDetail: string;
  primaryCtaLabel: string;
  primaryCtaView: "employment" | "schedule" | "timesheets";
};

export function myJobLifecycleCopy(input: {
  employee: Pick<Employee, "status" | "roleTitle" | "endDate" | "leave">;
  orgName: string;
  openOnboardingTasks: number;
  nextShiftLabel?: string | null;
  nextShiftDetail?: string | null;
  now?: Date;
}): MyJobLifecycleCopy {
  const { employee, orgName } = input;
  const gettingStarted = isGettingStartedEmployment(employee.status);
  const former = isFormerEmployment(employee.status);
  const onLeave = !former && !gettingStarted && isOnApprovedLeave(employee.leave, input.now);

  if (former) {
    const end = employee.endDate ? employee.endDate.slice(0, 10) : undefined;
    return {
      gettingStarted: false,
      former: true,
      onLeave: false,
      title: "Employment ended",
      description: `${employee.roleTitle} · ${employmentStatusLabel(employee.status)}${end ? ` · ended ${end}` : ""}`,
      heroEyebrow: "Employment ended",
      heroTitle: end ? `Ended ${end}` : "Employment has ended",
      heroDetail: `You still have historical pay and documents for ${orgName}. Active team chat and new shift actions are closed.`,
      primaryCtaLabel: "View employment & pay",
      primaryCtaView: "employment",
    };
  }

  if (gettingStarted) {
    const n = input.openOnboardingTasks;
    return {
      gettingStarted: true,
      former: false,
      onLeave: false,
      title: "Get ready for day one",
      description: `${employee.roleTitle} · ${employmentStatusLabel(employee.status)}`,
      heroEyebrow: "Getting started",
      heroTitle: "Finish setup before your first shift",
      heroDetail: `${n} onboarding task${n === 1 ? "" : "s"} still open · ${orgName}`,
      primaryCtaLabel: "Open onboarding",
      primaryCtaView: "employment",
    };
  }

  if (onLeave) {
    return {
      gettingStarted: false,
      former: false,
      onLeave: true,
      title: `You're on leave from ${orgName}`,
      description: `${employee.roleTitle} · On leave`,
      heroEyebrow: "On leave",
      heroTitle: "Approved leave is in effect",
      heroDetail: `When you're back, your next rostered shift will show here · ${orgName}`,
      primaryCtaLabel: "My Schedule",
      primaryCtaView: "schedule",
    };
  }

  return {
    gettingStarted: false,
    former: false,
    onLeave: false,
    title: orgName,
    description: `${employee.roleTitle} · ${employmentStatusLabel(employee.status)}`,
    heroEyebrow: "Next shift",
    heroTitle: input.nextShiftLabel ?? "No shift rostered yet",
    heroDetail: input.nextShiftDetail ?? "When your manager confirms a shift, it lands here.",
    primaryCtaLabel: "My Schedule",
    primaryCtaView: "schedule",
  };
}

/** Directory “next action” / readiness cell. */
export function teamMemberNextAction(employee: Pick<Employee, "status" | "endDate" | "maxWeeklyHours" | "leave">, openOnboardingTasks = 0): string {
  if (employee.status === "ended") {
    return employee.endDate ? `Ended ${employee.endDate.slice(0, 10)}` : "Employment ended";
  }
  if (employee.status === "inactive") return "Inactive";
  if (isGettingStartedEmployment(employee.status)) {
    return openOnboardingTasks > 0 ? `${openOnboardingTasks} onboarding open` : "Finish onboarding";
  }
  if (isOnApprovedLeave(employee.leave)) return "On leave";
  if (employee.maxWeeklyHours != null) return `${employee.maxWeeklyHours} hrs/wk`;
  return "Active";
}
