/**
 * Canonical Workplace deep links for employer Schedule/My Team/Payroll/Messages
 * and employee My Job. Notification writers and cross-tab CTAs should use these
 * so entity context survives navigation.
 */

export type WorkplaceHrefParams = {
  workplaceId?: string;
  shiftId?: string;
  assignmentId?: string;
  employeeId?: string;
  timesheetId?: string;
  conversationId?: string;
  payRunId?: string;
  /** ISO date or week Monday (YYYY-MM-DD). */
  date?: string;
  week?: string;
  /** HH:MM local start/end when opening Create shift from a slot. */
  start?: string;
  end?: string;
  q?: string;
  tab?: string;
  view?: string;
  employment?: string;
  highlight?: string;
  /**
   * Record-linked enquiry context for Messages ("Question this record").
   * Does not approve or mutate the subject — conversation only.
   */
  about?: "timesheet" | "shift" | "payslip" | "correction";
  aboutId?: string;
};

function qs(params: WorkplaceHrefParams): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v == null || v === "") continue;
    sp.set(k, v);
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

/** Employer Schedule (roster) with optional week / workplace / shift focus. */
export function employerScheduleHref(p: WorkplaceHrefParams = {}): string {
  return `/employer/roster${qs({
    workplaceId: p.workplaceId,
    shiftId: p.shiftId,
    assignmentId: p.assignmentId,
    employeeId: p.employeeId,
    date: p.date,
    week: p.week,
    start: p.start,
    end: p.end,
    q: p.q,
    tab: p.tab,
    view: p.view,
    highlight: p.highlight,
  })}`;
}

/** Employer My Team list or person detail. */
export function employerTeamHref(p: WorkplaceHrefParams = {}): string {
  if (p.employeeId) {
    return `/employer/employees/${p.employeeId}${qs({ tab: p.tab })}`;
  }
  return `/employer/employees${qs({ q: p.q, tab: p.tab, workplaceId: p.workplaceId })}`;
}

/** Employer payroll employee profile. */
export function employerPayrollEmployeeHref(employeeId: string, tab?: string): string {
  return `/employer/payroll/employees/${employeeId}${qs({ tab })}`;
}

/** Employer timesheets list or employee week. */
export function employerTimesheetsHref(p: WorkplaceHrefParams = {}): string {
  if (p.employeeId) {
    return `/employer/payroll/timesheets/${p.employeeId}${qs({ week: p.week, timesheetId: p.timesheetId })}`;
  }
  return `/employer/payroll/timesheets${qs({ week: p.week, q: p.q })}`;
}

/** Employer pay runs. A specific run opens its review page. */
export function employerPayRunHref(p: WorkplaceHrefParams = {}): string {
  if (p.payRunId) return `/employer/payroll/pay-runs/${p.payRunId}`;
  return `/employer/payroll/pay-runs`;
}

/** Employer leave list. */
export function employerLeaveHref(p: WorkplaceHrefParams = {}): string {
  return `/employer/payroll/leave${qs({ employeeId: p.employeeId, highlight: p.highlight })}`;
}

/** Employer team messages with optional conversation or open-or-create DM. */
export function employerTeamMessagesHref(p: WorkplaceHrefParams = {}): string {
  return `/employer/messages/team${qs({
    conversationId: p.conversationId,
    employeeId: p.employeeId,
    about: p.about,
    aboutId: p.aboutId ?? p.timesheetId,
  })}`;
}

/**
 * Open a private enquiry about a workplace record (timesheet/shift/payslip/correction).
 * Routes to Messages with subject params; the messages page resolves the record,
 * verifies access, attaches a compact card, and opens a DM with the permitted
 * recipient when possible. Formal approval stays on the record screen.
 */
export function questionRecordHref(p: {
  side: "employer" | "employee";
  about: "timesheet" | "shift" | "payslip" | "correction";
  aboutId: string;
  employeeId?: string;
  employment?: string;
}): string {
  if (p.side === "employer") {
    return employerTeamMessagesHref({
      employeeId: p.employeeId,
      about: p.about,
      aboutId: p.aboutId,
    });
  }
  return employeeTeamHref({
    employment: p.employment,
    about: p.about,
    aboutId: p.aboutId,
    employeeId: p.employeeId,
  });
}

/** Employer workplace notifications inbox. */
export function employerWorkplaceNotificationsHref(): string {
  return `/employer/notifications?section=workplace`;
}

/** Employee My Job deep links. */
export function employeeJobHref(p: WorkplaceHrefParams & { view?: string } = {}): string {
  return `/candidate/employee${qs({
    employment: p.employment,
    view: p.view,
    shiftId: p.shiftId,
    assignmentId: p.assignmentId,
    timesheetId: p.timesheetId,
    conversationId: p.conversationId,
    highlight: p.highlight,
    week: p.week,
    about: p.about,
    aboutId: p.aboutId,
  })}`;
}

export function employeeScheduleHref(p: WorkplaceHrefParams = {}): string {
  return employeeJobHref({ ...p, view: "schedule" });
}

export function employeeTimesheetsHref(p: WorkplaceHrefParams = {}): string {
  return employeeJobHref({ ...p, view: "timesheets" });
}

export function employeePayHref(p: WorkplaceHrefParams = {}): string {
  return employeeJobHref({ ...p, view: "pay" });
}

export function employeeRequestsHref(p: WorkplaceHrefParams = {}): string {
  return employeeJobHref({ ...p, view: "requests" });
}

export function employeeTeamHref(p: WorkplaceHrefParams = {}): string {
  return employeeJobHref({
    ...p,
    view: "team",
    // about / aboutId flow through employeeJobHref via qs when present on p
  });
}

/** Candidate Messages → Team view, preserving employment context when known. */
export function employeeMessagesHref(p: WorkplaceHrefParams = {}): string {
  return `/candidate/messages${qs({
    view: "team",
    employment: p.employment,
    conversationId: p.conversationId,
    employeeId: p.employeeId,
  })}`;
}

export function employeeMoreHref(p: WorkplaceHrefParams = {}): string {
  return employeeJobHref({ ...p, view: "more" });
}

export function employeeOverviewHref(p: WorkplaceHrefParams = {}): string {
  return employeeJobHref({ ...p, view: "overview" });
}

/** Week Monday (YYYY-MM-DD) in a timezone for schedule query params. */
export function weekMondayParam(iso: string, timeZone = "Australia/Sydney"): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }).formatToParts(d);
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  const wd = parts.find((p) => p.type === "weekday")?.value;
  if (!y || !m || !day) return d.toISOString().slice(0, 10);
  const date = new Date(`${y}-${m}-${day}T12:00:00Z`);
  const map: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
  const offset = map[wd ?? "Mon"] ?? 0;
  date.setUTCDate(date.getUTCDate() - offset);
  return date.toISOString().slice(0, 10);
}
