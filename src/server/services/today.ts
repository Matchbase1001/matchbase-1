import "server-only";
import type { DemoState } from "@/server/demo/state";
import type { Employee } from "@/lib/domain/workforce";
import { weekMondayParam } from "@/lib/workforce/workplace-hrefs";
import { shiftGaps, wf } from "./workforce";

/**
 * Shared task model for Today screens. Tasks are DERIVED from source records
 * at read time — there are no independently editable counters, so a task
 * disappears exactly when its source record changes.
 */
export interface WorkTask {
  id: string;
  kind: "shift_at_risk" | "cover_to_confirm" | "time_to_approve" | "starter_blocked" | "payroll_blocked" | "request_to_decide" | "shift_proposal" | "onboarding_task" | "pay_status";
  title: string;
  detail: string;
  href: string;
  actionLabel: string;
  severity: "high" | "normal";
  dueAt?: string;
}

const fmtT = (iso: string, tz: string) => new Intl.DateTimeFormat("en-AU", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

/** Skip gap/cover tasks whose window already ended (keep in-progress and future). */
export function isActiveShiftRisk(endsAt: string, now = new Date()): boolean {
  return new Date(endsAt).getTime() >= now.getTime();
}

export function employerTodayTasks(state: DemoState, orgId: string, now = new Date()): WorkTask[] {
  const s = wf(state);
  const tasks: WorkTask[] = [];
  for (const { shift, gaps } of shiftGaps(state, orgId)) {
    if (shift.status === "cancelled") continue;
    const activeGaps = gaps.filter((g) => isActiveShiftRisk(g.endsAt, now));
    if (activeGaps.length) {
      const workerMinutes = activeGaps.reduce((sum, g) => {
        const minutes = Math.max(0, Math.round((new Date(g.endsAt).getTime() - new Date(g.startsAt).getTime()) / 60_000));
        return sum + minutes * g.missing;
      }, 0);
      const hours = Math.round((workerMinutes / 60) * 10) / 10;
      const intervals = activeGaps
        .map((g) => `${fmtT(g.startsAt, shift.timezone)} – ${fmtT(g.endsAt, shift.timezone)} (${g.missing} short)`)
        .join("; ");
      const week = weekMondayParam(shift.startsAt, shift.timezone);
      tasks.push({
        id: `gap_${shift.id}`,
        kind: "shift_at_risk",
        title: `${shift.roleTitle} · ${hours} worker-hours uncovered`,
        detail: `${intervals} at ${shift.workplaceLabel}. Only confirmed cover reduces this.`,
        href: `/employer/roster?week=${week}&workplaceId=${shift.workplaceId}&shiftId=${shift.id}`,
        actionLabel: "Review cover",
        severity: "high",
        dueAt: activeGaps[0]?.startsAt,
      });
    }
    for (const a of (s.shiftAssignments ?? []).filter((x) => x.shiftId === shift.id && x.status === "accepted")) {
      if (!isActiveShiftRisk(a.endsAt, now)) continue;
      const emp = s.employees?.find((e) => e.id === a.employeeId);
      tasks.push({
        id: `confirm_${a.id}`, kind: "cover_to_confirm",
        title: `${emp?.fullName ?? "Employee"} accepted a shift — confirmation needed`,
        detail: `${fmtT(a.startsAt, shift.timezone)} – ${fmtT(a.endsAt, shift.timezone)}. The gap stays open until you confirm.`,
        href: "/employer/roster", actionLabel: "Confirm cover", severity: "high", dueAt: a.startsAt,
      });
    }
  }
  for (const t of (s.timesheets ?? []).filter((t) => t.orgId === orgId && t.status === "submitted")) {
    const emp = s.employees?.find((e) => e.id === t.employeeId);
    tasks.push({
      id: `ts_${t.id}`, kind: "time_to_approve",
      title: `Timesheet to approve — ${emp?.fullName ?? "Employee"}`,
      detail: `${fmtT(t.startsAt, t.timezone)} – ${fmtT(t.endsAt, t.timezone)}${t.unrostered ? " · unrostered time — needs review" : ""}`,
      href: `/employer/payroll/timesheets/${t.employeeId}`, actionLabel: "Review timesheet", severity: "normal", dueAt: t.startsAt,
    });
  }
  for (const e of (s.employees ?? []).filter((e) => e.orgId === orgId && e.status === "onboarding")) {
    const open = (s.onboardingTasks ?? []).filter((t) => t.employeeId === e.id && t.status !== "reviewed");
    if (open.length) tasks.push({
      id: `onb_${e.id}`, kind: "starter_blocked",
      title: `${e.fullName} starts ${e.startDate} — ${open.length} onboarding item${open.length > 1 ? "s" : ""} open`,
      detail: open.map((t) => t.label).join("; "),
      href: "/employer/employees", actionLabel: "Help starter", severity: "normal", dueAt: `${e.startDate}T09:00:00.000Z`,
    });
  }
  for (const r of (s.payRuns ?? []).filter((r) => r.orgId === orgId && r.status === "needs_recalculation")) {
    tasks.push({ id: `run_${r.id}`, kind: "payroll_blocked", title: "Pay run inputs changed — recalculation needed", detail: `${r.periodStartsAt.slice(0, 10)} – ${r.periodEndsAt.slice(0, 10)}. Stale numbers cannot be approved.`, href: "/employer/payroll", actionLabel: "Recalculate pay", severity: "high" });
  }
  const unprepared = (s.timesheets ?? []).filter((t) => t.orgId === orgId && t.status === "approved" && !t.consumedByPayRunId && !t.reservedByPayRunId).length;
  if (unprepared) tasks.push({ id: "pay_prepare", kind: "payroll_blocked", title: `${unprepared} approved timesheet${unprepared > 1 ? "s" : ""} not in a pay run`, detail: "Prepare pay for the chosen schedule and period when ready. Live payment stays blocked.", href: "/employer/payroll", actionLabel: "Prepare pay", severity: "normal" });
  for (const r of (s.recruitmentRequests ?? []).filter((r) => r.orgId === orgId && r.status === "submitted")) {
    tasks.push({ id: `req_${r.id}`, kind: "request_to_decide", title: `Recruitment request to decide — ${r.roleTitle} ×${r.requiredHeadcount}`, detail: `${r.workplaceLabel} · ${fmtT(r.startsAt, r.timezone)}`, href: "/employer/requests", actionLabel: "Decide request", severity: "normal", dueAt: r.startsAt });
  }
  return tasks.sort((a, b) => (a.severity === b.severity ? (a.dueAt ?? "9999").localeCompare(b.dueAt ?? "9999") : a.severity === "high" ? -1 : 1));
}

export function employeeTodayTasks(state: DemoState, employee: Employee): WorkTask[] {
  const s = wf(state);
  const tasks: WorkTask[] = [];
  const tz = s.shiftDemands?.find((d) => d.orgId === employee.orgId)?.timezone ?? "Australia/Sydney";
  for (const a of (s.shiftAssignments ?? []).filter((x) => x.employeeId === employee.id && x.status === "proposed")) {
    tasks.push({ id: `prop_${a.id}`, kind: "shift_proposal", title: "Shift proposed to you", detail: `${fmtT(a.startsAt, tz)} – ${fmtT(a.endsAt, tz)}. Accepting does not confirm it — your employer confirms next.`, href: `/candidate/employee?employment=${employee.id}&view=schedule`, actionLabel: "Respond", severity: "high", dueAt: a.startsAt });
  }
  for (const t of (s.onboardingTasks ?? []).filter((t) => t.employeeId === employee.id && (t.status === "not_started" || t.status === "needs_changes"))) {
    tasks.push({ id: `task_${t.id}`, kind: "onboarding_task", title: t.label, detail: t.status === "needs_changes" ? "Your employer asked for changes." : "Needed before your first shift / payroll readiness.", href: `/candidate/employee?employment=${employee.id}&view=employment`, actionLabel: "Open task", severity: "normal" });
  }
  const next = (s.shiftAssignments ?? []).filter((x) => x.employeeId === employee.id && x.status === "confirmed" && new Date(x.startsAt) > new Date()).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  if (next) tasks.unshift({ id: `next_${next.id}`, kind: "pay_status", title: "Your next shift", detail: `${fmtT(next.startsAt, tz)} – ${fmtT(next.endsAt, tz)} (${tz})`, href: `/candidate/employee?employment=${employee.id}&view=schedule`, actionLabel: "View work", severity: "normal", dueAt: next.startsAt });
  return tasks;
}
