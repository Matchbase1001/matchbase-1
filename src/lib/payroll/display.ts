import type { Employee, PayRun, PaySchedule, PayrollProfile, Timesheet } from "@/lib/domain/workforce";

export const aud = (cents: number) =>
  new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(cents / 100);

export function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length < 2) return { firstName: fullName, lastName: "" };
  return { firstName: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1]! };
}

export function payFrequencyLabel(schedule: PaySchedule | undefined): string {
  if (!schedule) return "—";
  const freq = schedule.frequency === "fortnightly" ? "Fortnightly" : schedule.frequency === "monthly" ? "Monthly" : "Weekly";
  return schedule.label.toLowerCase().startsWith(freq.toLowerCase()) || schedule.label.includes(" - ") || schedule.label.includes("(")
    ? schedule.label
    : `${freq} — ${schedule.label}`;
}

/** Safe calendar label for ISO/date strings; never throws on Invalid Date. */
export function safeDateLabel(value: string | undefined | null, fallback = "—"): string {
  if (!value) return fallback;
  const d = new Date(value.length <= 10 ? `${value}T12:00:00` : value);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

/** Demo next payday: next occurrence of schedule.payDay from today (or after last finalised pay date). */
export function nextPaymentDate(schedule: PaySchedule | undefined, runs: PayRun[]): string {
  if (!schedule) return "—";
  const last = runs
    .filter((r) => r.payScheduleId === schedule.id && !r.unscheduled && (r.status === "finalised" || r.status === "approved"))
    .sort((a, b) => b.payDate.localeCompare(a.payDate))[0];
  if (last) {
    const d = new Date(last.payDate.length <= 10 ? `${last.payDate}T12:00:00` : last.payDate);
    if (Number.isNaN(d.getTime())) return `Next ${schedule.payDay}`;
    if (schedule.frequency === "weekly") d.setDate(d.getDate() + 7);
    else if (schedule.frequency === "fortnightly") d.setDate(d.getDate() + 14);
    else d.setMonth(d.getMonth() + 1);
    if (Number.isNaN(d.getTime())) return `Next ${schedule.payDay}`;
    return d.toISOString().slice(0, 10);
  }
  return `Next ${schedule.payDay}`;
}

export type EmployeePayrollTab = "current" | "onboarding" | "past";

export function employeePayrollTab(e: Employee): EmployeePayrollTab {
  if (e.status === "ended" || e.status === "inactive") return "past";
  if (e.status === "onboarding" || e.status === "pending") return "onboarding";
  return "current";
}

export type TimesheetFilter = "all" | "pending" | "draft" | "approved" | "declined" | "missing" | "processed";

/** Map domain timesheet status (+ pay-run consumption) onto Xero-style list filters. */
export function timesheetFilter(t: Timesheet): Exclude<TimesheetFilter, "all" | "missing"> {
  if (t.consumedByPayRunId) return "processed";
  if (t.status === "submitted") return "pending";
  if (t.status === "draft") return "draft";
  if (t.status === "approved") return "approved";
  return "declined"; // returned
}

export function timesheetHours(t: Timesheet): number {
  const ms = new Date(t.endsAt).getTime() - new Date(t.startsAt).getTime();
  const unpaid = (t.unpaidBreakMinutes ?? t.breaks.reduce((s, b) => s + (!b.paid ? Math.max(0, Math.round((new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60_000)) : 0), 0)) * 60_000;
  return Math.max(0, (ms - unpaid) / 3_600_000);
}

export function formatHours(h: number): string {
  const rounded = Math.round(h * 100) / 100;
  return `${rounded} h`;
}

export function periodLabel(startsAt: string, endsAt: string): string {
  const opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", year: "numeric" };
  const a = new Date(startsAt).toLocaleDateString("en-AU", opts);
  const b = new Date(endsAt).toLocaleDateString("en-AU", opts);
  return `${a} – ${b}`;
}

export function actionRequiredForEmployee(
  e: Employee,
  profile: PayrollProfile | undefined,
  readinessBlockers: number,
): string {
  if (e.status === "onboarding") return "Complete onboarding";
  if (!profile || profile.taxDeclarationStatus === "missing") return "Tax declaration";
  if (profile.bankStatus === "missing") return "Bank details";
  if (profile.superStatus === "missing") return "Super choice";
  if (!profile.payScheduleId) return "Pay schedule";
  if (readinessBlockers > 0) return `${readinessBlockers} blocker(s)`;
  return "";
}

export function payRunStatusLabel(status: PayRun["status"]): string {
  if (status === "finalised") return "Finalised (not paid)";
  if (status === "calculated") return "Calculated";
  if (status === "approved") return "Approved";
  if (status === "needs_recalculation") return "Needs recalc";
  if (status === "cancelled") return "Cancelled";
  if (status === "reversed") return "Reversed";
  return "Draft";
}

/** High-level native payroll workflow steps (payment / STP / super stay separate). */
export const PAYROLL_WORKFLOW_STEPS = [
  "Approve timesheets",
  "Add pay run",
  "Review payslips",
  "Finalise",
  "Payment and reporting",
] as const;
