/**
 * Record-linked enquiries ("Question this record").
 * Resolves a timesheet / shift / payslip / correction, checks actor access,
 * builds a compact privacy-filtered card, and picks a chat recipient.
 * Chat never approves or mutates the subject.
 */

import { resolveAccess } from "@/lib/access/member-access";
import type { Permission } from "@/lib/access/permissions";
import type { OrgMember, PermissionSet } from "@/lib/domain/types";
import type {
  AttendanceCorrection,
  Employee,
  PayRun,
  Payslip,
  ShiftAssignment,
  ShiftDemand,
  Timesheet,
} from "@/lib/domain/workforce";
import { aud, formatHours, periodLabel, safeDateLabel, timesheetHours } from "@/lib/payroll/display";
import { formatClockLabel } from "@/lib/workforce/timesheet-review";
import {
  employeePayHref,
  employeeScheduleHref,
  employeeTeamHref,
  employeeTimesheetsHref,
  employerPayrollEmployeeHref,
  employerScheduleHref,
  employerTeamMessagesHref,
  employerTimesheetsHref,
  weekMondayParam,
} from "@/lib/workforce/workplace-hrefs";

export type EnquiryAbout = "timesheet" | "shift" | "payslip" | "correction";

export const ENQUIRY_ABOUT_LABEL: Record<EnquiryAbout, string> = {
  timesheet: "timesheet",
  shift: "shift",
  payslip: "payslip",
  correction: "correction",
};

export type EnquiryActor = {
  userId: string;
  /** Employer workspace side vs employee My Job / messages. */
  side: "employer" | "employee";
  /** Active org when acting as employer; optional for employees. */
  orgId?: string;
  /** Effective permissions in that org (empty when not an org member). */
  permissions: readonly Permission[];
  isOrgMember: boolean;
};

export type EnquiryRecipient = {
  userId: string;
  name: string;
  /** Why this person was chosen (stable for tests/UI). */
  reason: "subject_employee" | "timesheet_approver" | "payroll_viewer" | "roster_viewer" | "org_manager";
};

export type EnquirySubjectCard = {
  about: EnquiryAbout;
  aboutId: string;
  orgId: string;
  employeeId: string;
  employeeName: string;
  /** Short headline, e.g. "Timesheet · Barista · Pitt Street". */
  title: string;
  statusLabel: string;
  dateLabel: string;
  /** Non-sensitive detail lines only (hours, workplace, truncated reason). */
  details: string[];
  /** Net pay string only when viewer has payroll:view on a payslip. */
  netPayLabel?: string;
  openRecordHref: string;
  returnHref: string;
};

export type RecordEnquiryOk = {
  ok: true;
  card: EnquirySubjectCard;
  recipient?: EnquiryRecipient;
  /** Prefer this peer when opening team DM (openTeamDirect). */
  preferOpenUserId?: string;
};

export type RecordEnquiryDenied = {
  ok: false;
  reason: "not_found" | "forbidden" | "invalid";
  about?: EnquiryAbout;
  aboutId?: string;
};

export type RecordEnquiryResult = RecordEnquiryOk | RecordEnquiryDenied;

export type RecordEnquiryState = {
  timesheets?: Timesheet[];
  shiftDemands?: ShiftDemand[];
  shiftAssignments?: ShiftAssignment[];
  payslips?: Payslip[];
  payRuns?: PayRun[];
  attendanceCorrections?: AttendanceCorrection[];
  employees?: Employee[];
  members?: OrgMember[];
  permissionSets?: PermissionSet[];
  users?: { id: string; name: string }[];
};

const TIMESHEET_VIEW: Permission[] = ["timesheets:approve", "timesheets:create", "payroll:view", "employees:view"];
const SHIFT_VIEW: Permission[] = ["roster:view", "roster:edit", "roster:publish"];
const PAYSLIP_VIEW: Permission[] = ["payroll:view", "payroll:manage_data", "payroll:approve", "payroll:report"];
const CORRECTION_VIEW: Permission[] = ["timesheets:approve", "timesheets:create", "payroll:view"];

function hasAny(perms: readonly Permission[], needed: readonly Permission[]): boolean {
  return needed.some((p) => perms.includes(p));
}

function parseAbout(raw: string | undefined | null): EnquiryAbout | null {
  if (raw === "timesheet" || raw === "shift" || raw === "payslip" || raw === "correction") return raw;
  return null;
}

function userName(state: RecordEnquiryState, userId: string): string {
  return (
    state.users?.find((u) => u.id === userId)?.name ??
    state.employees?.find((e) => e.userId === userId)?.fullName ??
    "Teammate"
  );
}

function memberPerms(state: RecordEnquiryState, member: OrgMember): Permission[] {
  return resolveAccess(member, state.permissionSets ?? []).permissions;
}

/** Whether the actor may see this org record at all (before kind-specific gates). */
function actorInOrg(actor: EnquiryActor, orgId: string, employee: Employee | undefined): boolean {
  if (employee?.userId && employee.userId === actor.userId) return true;
  if (!actor.isOrgMember) return false;
  if (actor.orgId && actor.orgId !== orgId) return false;
  return true;
}

function canViewKind(actor: EnquiryActor, about: EnquiryAbout, isSelf: boolean): boolean {
  if (isSelf) return true;
  if (!actor.isOrgMember) return false;
  switch (about) {
    case "timesheet":
      return hasAny(actor.permissions, TIMESHEET_VIEW);
    case "shift":
      return hasAny(actor.permissions, SHIFT_VIEW);
    case "payslip":
      return hasAny(actor.permissions, PAYSLIP_VIEW);
    case "correction":
      return hasAny(actor.permissions, CORRECTION_VIEW);
  }
}

function canShowNetPay(actor: EnquiryActor): boolean {
  return actor.permissions.includes("payroll:view");
}

type ResolvedRecord =
  | { about: "timesheet"; record: Timesheet; employee: Employee }
  | { about: "shift"; record: ShiftDemand; assignment?: ShiftAssignment; employee?: Employee }
  | { about: "payslip"; record: Payslip; payRun?: PayRun; employee: Employee }
  | { about: "correction"; record: AttendanceCorrection; employee: Employee };

function findRecord(state: RecordEnquiryState, about: EnquiryAbout, aboutId: string): ResolvedRecord | null {
  const employees = state.employees ?? [];
  if (about === "timesheet") {
    const record = (state.timesheets ?? []).find((t) => t.id === aboutId);
    if (!record) return null;
    const employee = employees.find((e) => e.id === record.employeeId);
    if (!employee) return null;
    return { about, record, employee };
  }
  if (about === "payslip") {
    const record = (state.payslips ?? []).find((p) => p.id === aboutId);
    if (!record) return null;
    const employee = employees.find((e) => e.id === record.employeeId);
    if (!employee) return null;
    const payRun = (state.payRuns ?? []).find((r) => r.id === record.payRunId);
    return { about, record, payRun, employee };
  }
  if (about === "correction") {
    const record = (state.attendanceCorrections ?? []).find((c) => c.id === aboutId);
    if (!record) return null;
    const employee = employees.find((e) => e.id === record.employeeId);
    if (!employee) return null;
    return { about, record, employee };
  }
  // shift: accept demand id or assignment id
  const demand = (state.shiftDemands ?? []).find((d) => d.id === aboutId);
  if (demand) {
    const assignment = (state.shiftAssignments ?? []).find(
      (a) => a.shiftId === demand.id && (a.status === "confirmed" || a.status === "accepted" || a.status === "proposed"),
    );
    const employee = assignment ? employees.find((e) => e.id === assignment.employeeId) : undefined;
    return { about: "shift", record: demand, assignment, employee };
  }
  const assignment = (state.shiftAssignments ?? []).find((a) => a.id === aboutId);
  if (!assignment) return null;
  const shift = (state.shiftDemands ?? []).find((d) => d.id === assignment.shiftId);
  if (!shift) return null;
  const employee = employees.find((e) => e.id === assignment.employeeId);
  return { about: "shift", record: shift, assignment, employee };
}

function employmentFor(actor: EnquiryActor, employee: Employee | undefined, employmentId?: string): string | undefined {
  if (employmentId) return employmentId;
  if (employee?.userId === actor.userId) return employee.id;
  return undefined;
}

function openAndReturnHrefs(
  actor: EnquiryActor,
  resolved: ResolvedRecord,
  employmentId?: string,
): { openRecordHref: string; returnHref: string } {
  const emp = "employee" in resolved ? resolved.employee : undefined;
  const employment = employmentFor(actor, emp, employmentId);

  if (resolved.about === "timesheet") {
    const t = resolved.record;
    if (actor.side === "employer") {
      const href = employerTimesheetsHref({ employeeId: t.employeeId, timesheetId: t.id });
      return { openRecordHref: href, returnHref: href };
    }
    const href = employeeTimesheetsHref({ employment, timesheetId: t.id });
    return { openRecordHref: href, returnHref: href };
  }
  if (resolved.about === "payslip") {
    if (actor.side === "employer") {
      const href = employerPayrollEmployeeHref(resolved.record.employeeId, "payslips");
      return { openRecordHref: href, returnHref: href };
    }
    const href = employeePayHref({ employment, highlight: resolved.record.id });
    return { openRecordHref: href, returnHref: href };
  }
  if (resolved.about === "correction") {
    if (actor.side === "employer") {
      const href = employerTimesheetsHref({
        employeeId: resolved.record.employeeId,
        timesheetId: resolved.record.relatedTimesheetId,
      });
      return { openRecordHref: href, returnHref: href };
    }
    const qs = new URLSearchParams();
    if (employment) qs.set("employment", employment);
    qs.set("view", "time");
    qs.set("highlight", resolved.record.id);
    const timeHref = `/candidate/employee?${qs.toString()}`;
    return { openRecordHref: timeHref, returnHref: timeHref };
  }
  // shift
  const shift = resolved.record;
  const assignment = resolved.assignment;
  const week = weekMondayParam(shift.startsAt, shift.timezone);
  if (actor.side === "employer") {
    const href = employerScheduleHref({
      workplaceId: shift.workplaceId,
      shiftId: shift.id,
      assignmentId: assignment?.id,
      employeeId: emp?.id,
      week,
    });
    return { openRecordHref: href, returnHref: href };
  }
  const href = employeeScheduleHref({
    employment,
    shiftId: shift.id,
    assignmentId: assignment?.id,
  });
  return { openRecordHref: href, returnHref: href };
}

function buildCard(actor: EnquiryActor, resolved: ResolvedRecord, employmentId?: string): EnquirySubjectCard {
  const { openRecordHref, returnHref } = openAndReturnHrefs(actor, resolved, employmentId);
  const emp = "employee" in resolved ? resolved.employee : undefined;
  const employeeNameLabel = emp?.fullName || "Team member";
  const showEmployeeOnCard = !!(actor.isOrgMember && emp?.userId && emp.userId !== actor.userId && emp.id);

  if (resolved.about === "timesheet") {
    const t = resolved.record;
    const tz = t.timezone || "Australia/Sydney";
    const details: string[] = [
      `${formatClockLabel(t.startsAt, tz)} – ${formatClockLabel(t.endsAt, tz)}`,
      formatHours(timesheetHours(t)),
    ];
    if (t.source) details.push(`Source: ${t.source}`);
    if (t.unrostered) details.push("Unrostered");
    return {
      about: "timesheet",
      aboutId: t.id,
      orgId: t.orgId,
      employeeId: t.employeeId,
      employeeName: employeeNameLabel,
      title: showEmployeeOnCard
        ? `Timesheet · ${employeeNameLabel} · ${t.roleTitle}`
        : `Timesheet · ${t.roleTitle} · ${t.workplaceLabel}`,
      statusLabel: t.status,
      dateLabel: periodLabel(t.startsAt, t.endsAt),
      details: showEmployeeOnCard ? [...details, t.workplaceLabel] : details,
      openRecordHref,
      returnHref,
    };
  }

  if (resolved.about === "payslip") {
    const p = resolved.record;
    const run = resolved.payRun;
    const details: string[] = [];
    if (run) {
      details.push(`Period ${safeDateLabel(run.periodStartsAt)} – ${safeDateLabel(run.periodEndsAt)}`);
      details.push(`Pay date ${safeDateLabel(run.payDate)}`);
      details.push(`Run ${run.status}${p.synthetic ? " · synthetic" : ""}`);
    } else {
      details.push(p.synthetic ? "Synthetic payslip" : "Payslip");
    }
    // Never include TFN/bank. Net pay only with payroll:view.
    const netPayLabel = canShowNetPay(actor) ? aud(p.netCents) : undefined;
    return {
      about: "payslip",
      aboutId: p.id,
      orgId: p.orgId,
      employeeId: p.employeeId,
      employeeName: employeeNameLabel,
      title: showEmployeeOnCard ? `Payslip · ${employeeNameLabel}` : "Payslip",
      statusLabel: run?.status ?? "issued",
      dateLabel: run ? safeDateLabel(run.payDate) : safeDateLabel(p.createdAt),
      details,
      netPayLabel,
      openRecordHref,
      returnHref,
    };
  }

  if (resolved.about === "correction") {
    const c = resolved.record;
    const details: string[] = [];
    if (c.reason) details.push(c.reason.length > 120 ? `${c.reason.slice(0, 117)}…` : c.reason);
    if (c.proposedStartsAt && c.proposedEndsAt) {
      details.push(
        `Proposed ${formatClockLabel(c.proposedStartsAt, "Australia/Sydney")} – ${formatClockLabel(c.proposedEndsAt, "Australia/Sydney")}`,
      );
    }
    return {
      about: "correction",
      aboutId: c.id,
      orgId: c.orgId,
      employeeId: c.employeeId,
      employeeName: employeeNameLabel,
      title: showEmployeeOnCard ? `Correction · ${employeeNameLabel}` : "Attendance correction",
      statusLabel: c.status,
      dateLabel: safeDateLabel(c.createdAt),
      details,
      openRecordHref,
      returnHref,
    };
  }

  const shift = resolved.record;
  const assignment = resolved.assignment;
  const tz = shift.timezone || "Australia/Sydney";
  const details: string[] = [
    `${formatClockLabel(shift.startsAt, tz)} – ${formatClockLabel(shift.endsAt, tz)}`,
    shift.workplaceLabel,
  ];
  if (assignment) details.push(`Assignment ${assignment.status}`);
  return {
    about: "shift",
    aboutId: shift.id,
    orgId: shift.orgId,
    employeeId: emp?.id ?? "",
    employeeName: employeeNameLabel,
    title: showEmployeeOnCard
      ? `Shift · ${employeeNameLabel} · ${shift.roleTitle}`
      : `Shift · ${shift.roleTitle} · ${shift.workplaceLabel}`,
    statusLabel: shift.status,
    dateLabel: periodLabel(shift.startsAt, shift.endsAt),
    details,
    openRecordHref,
    returnHref,
  };
}

/**
 * Prefer the subject employee when a manager opens an enquiry; when the
 * employee asks, prefer a manager with the matching workplace permission.
 */
export function chooseEnquiryRecipient(
  state: RecordEnquiryState,
  actor: EnquiryActor,
  about: EnquiryAbout,
  employee: Employee,
): EnquiryRecipient | undefined {
  const isSelf = !!employee.userId && employee.userId === actor.userId;

  if (!isSelf && employee.userId) {
    return {
      userId: employee.userId,
      name: employee.fullName,
      reason: "subject_employee",
    };
  }

  const orgId = employee.orgId;
  const needed: Permission[] =
    about === "payslip"
      ? ["payroll:view", "payroll:approve", "payroll:manage_data"]
      : about === "shift"
        ? ["roster:view", "roster:edit", "roster:publish"]
        : ["timesheets:approve", "timesheets:create"];

  const reason: EnquiryRecipient["reason"] =
    about === "payslip" ? "payroll_viewer" : about === "shift" ? "roster_viewer" : "timesheet_approver";

  const scored: { userId: string; name: string; score: number }[] = [];
  for (const m of state.members ?? []) {
    if (m.orgId !== orgId || m.userId === actor.userId) continue;
    const perms = memberPerms(state, m);
    const hit = needed.findIndex((p) => perms.includes(p));
    if (hit < 0) continue;
    scored.push({ userId: m.userId, name: userName(state, m.userId), score: hit });
  }
  scored.sort((a, b) => a.score - b.score || a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId));
  const best = scored[0];
  if (best) return { userId: best.userId, name: best.name, reason };

  // Fallback: any other org member (manager) so the employee still has someone to ask.
  const fallback = (state.members ?? [])
    .filter((m) => m.orgId === orgId && m.userId !== actor.userId)
    .map((m) => ({ userId: m.userId, name: userName(state, m.userId) }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId))[0];
  if (fallback) return { ...fallback, reason: "org_manager" };
  return undefined;
}

/**
 * Resolve a record-linked enquiry subject for the given actor.
 * Does not create conversations or mutate approval state.
 */
export function resolveRecordEnquiry(args: {
  state: RecordEnquiryState;
  actor: EnquiryActor;
  about: string | undefined | null;
  aboutId: string | undefined | null;
  /** Employee employment id for employee-side deep links. */
  employmentId?: string;
}): RecordEnquiryResult {
  const about = parseAbout(args.about ?? undefined);
  const aboutId = args.aboutId?.trim();
  if (!about || !aboutId) return { ok: false, reason: "invalid" };

  const resolved = findRecord(args.state, about, aboutId);
  if (!resolved) return { ok: false, reason: "not_found", about, aboutId };

  const employee = "employee" in resolved ? resolved.employee : undefined;
  const orgId = resolved.record.orgId;
  if (!actorInOrg(args.actor, orgId, employee)) {
    return { ok: false, reason: "forbidden", about, aboutId };
  }

  const isSelf = !!employee?.userId && employee.userId === args.actor.userId;
  // Unassigned / no-employee shift: only org members with roster permission.
  if (!employee) {
    if (!args.actor.isOrgMember || !canViewKind(args.actor, about, false)) {
      return { ok: false, reason: "forbidden", about, aboutId };
    }
  } else if (!canViewKind(args.actor, about, isSelf)) {
    return { ok: false, reason: "forbidden", about, aboutId };
  }

  const card = buildCard(args.actor, resolved, args.employmentId);
  const recipient = employee?.userId ? chooseEnquiryRecipient(args.state, args.actor, about, employee) : undefined;

  return {
    ok: true,
    card,
    recipient,
    preferOpenUserId: recipient?.userId,
  };
}

/** Messages href that carries enquiry context (employer or employee). */
export function enquiryMessagesHref(p: {
  side: "employer" | "employee";
  about: EnquiryAbout;
  aboutId: string;
  employeeId?: string;
  employment?: string;
  conversationId?: string;
}): string {
  if (p.side === "employer") {
    return employerTeamMessagesHref({
      conversationId: p.conversationId,
      employeeId: p.employeeId,
      about: p.about,
      aboutId: p.aboutId,
    });
  }
  return employeeTeamHref({
    employment: p.employment,
    conversationId: p.conversationId,
    about: p.about,
    aboutId: p.aboutId,
    employeeId: p.employeeId,
  });
}
