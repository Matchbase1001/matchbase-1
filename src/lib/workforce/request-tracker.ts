/**
 * Shared request tracker presentation — maps existing domain records into a
 * consistent list model. Does NOT store or mutate approval state; each
 * workflow keeps its own permissions and transitions.
 */

import type {
  AttendanceCorrection,
  Employee,
  ExtraHoursRequest,
  LeaveRecord,
  OnboardingTask,
  RecruitmentRequest,
  ShiftDemand,
  ShiftSwapRequest,
  Timesheet,
} from "@/lib/domain/workforce";
import {
  employerLeaveHref,
  employerScheduleHref,
  employerTeamHref,
  employerTimesheetsHref,
  employeeRequestsHref,
  weekMondayParam,
} from "@/lib/workforce/workplace-hrefs";

export type TrackedRequestKind =
  | "leave"
  | "absence"
  | "swap"
  | "extra_hours"
  | "attendance_correction"
  | "onboarding_review"
  | "payroll_enquiry"
  | "recruitment";

export type TrackedStatusTone = "neutral" | "positive" | "warning" | "danger" | "primary" | "intelligence";

export type TrackedHistoryEntry = {
  at: string;
  label: string;
  by?: string;
};

export type TrackedRequest = {
  id: string;
  kind: TrackedRequestKind;
  kindLabel: string;
  /** Subject record summary (person / shift / task). */
  subjectLabel: string;
  subjectHref: string;
  requesterLabel: string;
  responsibleLabel: string;
  status: string;
  statusTone: TrackedStatusTone;
  nextAction: string;
  deadline?: string;
  decisionReason?: string;
  history: TrackedHistoryEntry[];
  /** Presentation-only — UI still uses domain-specific action components. */
  canAmend: boolean;
  canWithdraw: boolean;
  sortAt: string;
};

export type RequestNameMaps = {
  employeeName?: (id: string) => string | undefined;
  userName?: (id: string) => string | undefined;
  shiftLabel?: (id: string) => string | undefined;
};

const KIND_LABEL: Record<TrackedRequestKind, string> = {
  leave: "Leave",
  absence: "Absence",
  swap: "Swap / cover",
  extra_hours: "Extra hours",
  attendance_correction: "Attendance correction",
  onboarding_review: "Onboarding review",
  payroll_enquiry: "Payroll enquiry",
  recruitment: "Recruitment",
};

function nameOr(id: string | undefined, lookup?: (id: string) => string | undefined, fallback = "Unknown"): string {
  if (!id) return "—";
  return lookup?.(id) ?? fallback;
}

function toneForOpen(status: string): TrackedStatusTone {
  if (status === "approved" || status === "reviewed" || status === "recruiting" || status === "filled") return "positive";
  if (status === "declined" || status === "rejected" || status === "expired" || status === "cancelled" || status === "withdrawn") return "danger";
  if (status === "pending" || status === "requested" || status === "accepted" || status === "submitted" || status === "needs_changes" || status === "returned") {
    return "warning";
  }
  return "neutral";
}

function leaveKind(leave: LeaveRecord): TrackedRequestKind {
  return leave.reportedAbsence || leave.kind === "sick" || leave.kind === "carers" ? "absence" : "leave";
}

/** Present one leave / absence row from `employees.leave` (SoT). */
export function presentLeaveRequest(
  leave: LeaveRecord,
  employee: Pick<Employee, "id" | "fullName" | "orgId">,
  maps: RequestNameMaps = {},
  opts?: { side?: "employer" | "employee" },
): TrackedRequest {
  const kind = leaveKind(leave);
  const decidedBy = leave.decidedBy ? nameOr(leave.decidedBy, maps.userName) : undefined;
  // Prefer real submission/decision timestamps — never treat leave start/end as those events.
  const submittedAt = leave.createdAt || leave.startsAt;
  const decidedAt = leave.decidedAt;
  const history: TrackedHistoryEntry[] = [
    { at: submittedAt, label: leave.reportedAbsence ? "Absence reported" : "Leave requested", by: employee.fullName },
  ];
  if (leave.status === "withdrawn") {
    history.push({ at: leave.updatedAt || decidedAt || submittedAt, label: "Withdrawn by employee", by: employee.fullName });
  } else if (leave.status !== "pending" && decidedBy) {
    history.push({
      at: decidedAt || leave.updatedAt || submittedAt,
      label: leave.status === "approved" ? "Approved" : "Declined",
      by: decidedBy,
    });
  }
  const open = leave.status === "pending";
  const subjectHref =
    opts?.side === "employee"
      ? employeeRequestsHref({ employment: employee.id, highlight: leave.id })
      : employerLeaveHref({ employeeId: employee.id, highlight: leave.id });

  let nextAction = "Closed";
  if (open) {
    nextAction =
      opts?.side === "employee"
        ? "Amend or withdraw while pending"
        : leave.reportedAbsence
          ? "Acknowledge / decide absence"
          : "Approve or decline leave";
  } else if (leave.status === "approved") {
    nextAction = "Coverage updated — no further action";
  } else if (leave.status === "withdrawn") {
    nextAction = "Withdrawn — no further action";
  }

  return {
    id: leave.id,
    kind,
    kindLabel: KIND_LABEL[kind],
    subjectLabel: `${employee.fullName} · ${leave.kind} · ${leave.startsAt.slice(0, 10)} – ${leave.endsAt.slice(0, 10)}`,
    subjectHref,
    requesterLabel: employee.fullName,
    responsibleLabel: open ? "Manager (roster)" : decidedBy ?? (leave.status === "withdrawn" ? employee.fullName : "—"),
    status: leave.status,
    statusTone: toneForOpen(leave.status),
    nextAction,
    deadline: leave.startsAt,
    // Applicant/employee note is not a manager decision reason.
    decisionReason: leave.status === "pending" ? undefined : leave.decisionReason || undefined,
    history,
    canAmend: open,
    canWithdraw: open,
    sortAt: submittedAt,
  };
}

/** Present a shift swap / cover request. */
export function presentSwapRequest(
  req: ShiftSwapRequest,
  maps: RequestNameMaps = {},
  opts?: {
    shift?: Pick<ShiftDemand, "roleTitle" | "workplaceLabel" | "startsAt" | "timezone">;
    side?: "employer" | "employee";
    employmentId?: string;
  },
): TrackedRequest {
  const from = nameOr(req.fromEmployeeId, maps.employeeName, req.fromEmployeeId);
  const to = req.toEmployeeId ? nameOr(req.toEmployeeId, maps.employeeName, req.toEmployeeId) : "open cover";
  const shiftLabel =
    opts?.shift
      ? `${opts.shift.roleTitle} · ${opts.shift.workplaceLabel}`
      : maps.shiftLabel?.(req.shiftId) ?? req.shiftId;
  const open = req.status === "requested" || req.status === "accepted";
  const decidedBy = req.decidedBy ? nameOr(req.decidedBy, maps.userName) : undefined;
  const history: TrackedHistoryEntry[] = [{ at: req.createdAt, label: "Swap requested", by: from }];
  if (req.respondedAt) history.push({ at: req.respondedAt, label: req.status === "declined" ? "Cover declined" : "Cover accepted", by: to });
  if (req.decidedAt) history.push({ at: req.decidedAt, label: req.status === "approved" ? "Manager approved" : "Manager rejected", by: decidedBy });

  let nextAction = "Closed";
  if (req.status === "requested" && req.toEmployeeId) nextAction = `Waiting for ${to} to accept`;
  else if (req.status === "requested") nextAction = "Manager can approve open cover";
  else if (req.status === "accepted") nextAction = "Manager approve or reject";

  return {
    id: req.id,
    kind: "swap",
    kindLabel: KIND_LABEL.swap,
    subjectLabel: `${shiftLabel} · ${from} → ${to}`,
    subjectHref:
      opts?.side === "employee"
        ? employeeRequestsHref({ employment: opts.employmentId ?? req.fromEmployeeId, highlight: req.id })
        : employerScheduleHref({
      shiftId: req.shiftId,
      assignmentId: req.assignmentId,
      highlight: req.id,
      week: opts?.shift ? weekMondayParam(opts.shift.startsAt, opts.shift.timezone) : undefined,
      view: "swap",
    }),
    requesterLabel: from,
    responsibleLabel: open ? (req.status === "requested" && req.toEmployeeId ? to : "Manager (roster)") : decidedBy ?? "—",
    status: req.status,
    statusTone: toneForOpen(req.status),
    nextAction,
    deadline: req.expiresAt ?? opts?.shift?.startsAt,
    decisionReason: req.note,
    history,
    canAmend: false,
    canWithdraw: req.status === "requested" || req.status === "accepted",
    sortAt: req.updatedAt || req.createdAt,
  };
}

/** Present an extra-hours request. */
export function presentExtraHoursRequest(
  req: ExtraHoursRequest,
  maps: RequestNameMaps = {},
  opts?: {
    shift?: Pick<ShiftDemand, "roleTitle" | "workplaceLabel" | "startsAt" | "timezone">;
    side?: "employer" | "employee";
    employmentId?: string;
  },
): TrackedRequest {
  const emp = nameOr(req.employeeId, maps.employeeName, req.employeeId);
  const shiftLabel =
    opts?.shift
      ? `${opts.shift.roleTitle} · ${opts.shift.workplaceLabel}`
      : maps.shiftLabel?.(req.shiftId) ?? req.shiftId;
  const open = req.status === "pending";
  const decidedBy = req.decidedBy ? nameOr(req.decidedBy, maps.userName) : undefined;
  const history: TrackedHistoryEntry[] = [{ at: req.createdAt, label: "Extra hours requested", by: emp }];
  if (!open && decidedBy) {
    history.push({ at: req.updatedAt, label: req.status === "approved" ? "Approved (needs confirm)" : req.status, by: decidedBy });
  }

  return {
    id: req.id,
    kind: "extra_hours",
    kindLabel: KIND_LABEL.extra_hours,
    subjectLabel: `${emp} · ${shiftLabel}`,
    subjectHref:
      opts?.side === "employee"
        ? employeeRequestsHref({ employment: opts.employmentId ?? req.employeeId, highlight: req.id })
        : employerScheduleHref({
            shiftId: req.shiftId,
            week: opts?.shift ? weekMondayParam(opts.shift.startsAt, opts.shift.timezone) : undefined,
          }),
    requesterLabel: emp,
    responsibleLabel: open ? "Manager (roster)" : decidedBy ?? "—",
    status: req.status,
    statusTone: toneForOpen(req.status),
    nextAction: open
      ? "Approve or decline (approval still needs roster confirm)"
      : req.status === "approved"
        ? "Confirm assignment on Schedule"
        : "Closed",
    deadline: opts?.shift?.startsAt,
    // Employee note is the request rationale, not a manager decision.
    decisionReason: open ? undefined : req.note,
    history,
    canAmend: false,
    canWithdraw: open,
    sortAt: req.updatedAt || req.createdAt,
  };
}

/** Present an attendance correction. */
export function presentAttendanceCorrection(
  correction: AttendanceCorrection,
  maps: RequestNameMaps = {},
): TrackedRequest {
  const emp = nameOr(correction.employeeId, maps.employeeName, correction.employeeId);
  const requester = nameOr(correction.requestedBy, maps.userName, emp);
  const reviewer = correction.reviewedBy ? nameOr(correction.reviewedBy, maps.userName) : undefined;
  const open = correction.status === "pending";
  const history: TrackedHistoryEntry[] = [{ at: correction.createdAt, label: "Correction requested", by: requester }];
  if (!open && reviewer) {
    history.push({
      at: correction.updatedAt,
      label: correction.status === "approved" ? "Approved" : "Rejected",
      by: reviewer,
    });
  }

  return {
    id: correction.id,
    kind: "attendance_correction",
    kindLabel: KIND_LABEL.attendance_correction,
    subjectLabel: `${emp} · ${correction.reason.slice(0, 80)}`,
    subjectHref: employerTimesheetsHref({ employeeId: correction.employeeId, timesheetId: correction.relatedTimesheetId }),
    requesterLabel: requester,
    responsibleLabel: open ? "Manager (timesheets)" : reviewer ?? "—",
    status: correction.status,
    statusTone: toneForOpen(correction.status),
    nextAction: open ? "Approve or reject correction" : "Closed — payable time updated if approved",
    decisionReason: correction.reviewReason ?? correction.reason,
    history,
    canAmend: open,
    canWithdraw: open,
    sortAt: correction.updatedAt || correction.createdAt,
  };
}

/** Present an onboarding task awaiting review. */
export function presentOnboardingReview(
  task: OnboardingTask,
  maps: RequestNameMaps = {},
): TrackedRequest {
  const emp = nameOr(task.employeeId, maps.employeeName, task.employeeId);
  const open = task.status === "submitted" || task.status === "needs_changes";
  const history: TrackedHistoryEntry[] = [
    { at: task.updatedAt, label: `Task ${task.status.replaceAll("_", " ")}`, by: emp },
  ];

  return {
    id: task.id,
    kind: "onboarding_review",
    kindLabel: KIND_LABEL.onboarding_review,
    subjectLabel: `${emp} · ${task.label}`,
    subjectHref: employerTeamHref({ employeeId: task.employeeId, tab: "onboarding" }),
    requesterLabel: emp,
    responsibleLabel: open ? "Onboarding reviewer" : "—",
    status: task.status.replaceAll("_", " "),
    statusTone: toneForOpen(task.status),
    nextAction:
      task.status === "submitted"
        ? "Review submitted evidence"
        : task.status === "needs_changes"
          ? "Waiting for employee to resubmit"
          : task.status === "reviewed"
            ? "Reviewed"
            : "Employee to complete",
    history,
    canAmend: false,
    canWithdraw: false,
    sortAt: task.updatedAt,
  };
}

/**
 * Payroll enquiry presentation over returned timesheets (SoT).
 * Formal approval stays on the timesheet — this is a tracker view only.
 */
export function presentPayrollEnquiry(
  timesheet: Timesheet,
  maps: RequestNameMaps = {},
): TrackedRequest {
  const emp = nameOr(timesheet.employeeId, maps.employeeName, timesheet.employeeId);
  const history: TrackedHistoryEntry[] = [
    { at: timesheet.updatedAt, label: timesheet.status === "returned" ? "Returned for changes" : "Submitted for review", by: emp },
  ];

  return {
    id: timesheet.id,
    kind: "payroll_enquiry",
    kindLabel: KIND_LABEL.payroll_enquiry,
    subjectLabel: `${emp} · ${timesheet.roleTitle} · ${timesheet.startsAt.slice(0, 10)}`,
    subjectHref: employerTimesheetsHref({ employeeId: timesheet.employeeId, timesheetId: timesheet.id }),
    requesterLabel: emp,
    responsibleLabel: timesheet.status === "returned" ? emp : "Payroll / timesheet approver",
    status: timesheet.status,
    statusTone: toneForOpen(timesheet.status),
    nextAction:
      timesheet.status === "returned"
        ? "Employee to amend and resubmit"
        : timesheet.status === "submitted"
          ? "Approve, return, or question the record"
          : "Closed",
    decisionReason: timesheet.returnReason,
    history,
    canAmend: timesheet.status === "returned",
    canWithdraw: false,
    sortAt: timesheet.updatedAt,
  };
}

/** Present a recruitment / hiring cover request. */
export function presentRecruitmentRequest(
  req: RecruitmentRequest,
  maps: RequestNameMaps = {},
): TrackedRequest {
  const submitter = nameOr(req.submittedBy, maps.userName, req.submittedBy);
  const approver = req.approvedBy ? nameOr(req.approvedBy, maps.userName) : undefined;
  const open = req.status === "submitted" || req.status === "draft";
  const history: TrackedHistoryEntry[] = (req.revisions ?? []).map((r) => ({
    at: r.at,
    label: r.note,
    by: nameOr(r.by, maps.userName, r.by),
  }));
  if (!history.length) history.push({ at: req.createdAt, label: "Request created", by: submitter });

  return {
    id: req.id,
    kind: "recruitment",
    kindLabel: KIND_LABEL.recruitment,
    subjectLabel: `${req.roleTitle} · ${req.workplaceLabel} · ×${req.requiredHeadcount}`,
    subjectHref: `/employer/requests?highlight=${encodeURIComponent(req.id)}&tab=hiring`,
    requesterLabel: submitter,
    responsibleLabel: open ? "Hiring approver" : approver ?? "—",
    status: req.status,
    statusTone: toneForOpen(req.status),
    nextAction:
      req.status === "submitted"
        ? "Approve or reject (separate from submitting)"
        : req.status === "approved"
          ? "Convert / link job"
          : req.status === "recruiting"
            ? "Hiring in progress"
            : "Closed",
    deadline: req.intendedStartDate,
    decisionReason: req.justification,
    history,
    canAmend: req.status === "draft" || req.status === "submitted",
    canWithdraw: req.status === "draft" || req.status === "submitted",
    sortAt: req.updatedAt || req.createdAt,
  };
}

export type AssembleRequestTrackerInput = {
  orgId: string;
  employees?: Employee[];
  leaveOpenOnly?: boolean;
  swaps?: ShiftSwapRequest[];
  extraHours?: ExtraHoursRequest[];
  corrections?: AttendanceCorrection[];
  onboardingTasks?: OnboardingTask[];
  timesheets?: Timesheet[];
  recruitment?: RecruitmentRequest[];
  shifts?: ShiftDemand[];
  maps?: RequestNameMaps;
  /** When set, only these kinds are included. */
  kinds?: TrackedRequestKind[];
  /** Default: open/actionable first. Pass false for full history. */
  openOnly?: boolean;
};

function isOpenTracked(row: TrackedRequest): boolean {
  const s = row.status.toLowerCase().replaceAll(" ", "_");
  return (
    s === "pending" ||
    s === "requested" ||
    s === "accepted" ||
    s === "submitted" ||
    s === "needs_changes" ||
    s === "returned" ||
    s === "draft"
  );
}

/** Assemble a sorted tracker list from domain SoT collections. */
export function assembleRequestTracker(input: AssembleRequestTrackerInput): TrackedRequest[] {
  const maps: RequestNameMaps = {
    ...input.maps,
    employeeName:
      input.maps?.employeeName ??
      ((id) => input.employees?.find((e) => e.id === id)?.fullName),
  };
  const shiftById = new Map((input.shifts ?? []).map((s) => [s.id, s]));
  const allow = (kind: TrackedRequestKind) => !input.kinds || input.kinds.includes(kind);
  const rows: TrackedRequest[] = [];

  if (allow("leave") || allow("absence")) {
    for (const e of input.employees ?? []) {
      if (e.orgId !== input.orgId) continue;
      for (const leave of e.leave ?? []) {
        if (input.leaveOpenOnly && leave.status !== "pending") continue;
        const row = presentLeaveRequest(leave, e, maps);
        if (!allow(row.kind)) continue;
        rows.push(row);
      }
    }
  }

  if (allow("swap")) {
    for (const req of input.swaps ?? []) {
      if (req.orgId !== input.orgId) continue;
      rows.push(presentSwapRequest(req, maps, { shift: shiftById.get(req.shiftId) }));
    }
  }

  if (allow("extra_hours")) {
    for (const req of input.extraHours ?? []) {
      if (req.orgId !== input.orgId) continue;
      rows.push(presentExtraHoursRequest(req, maps, { shift: shiftById.get(req.shiftId) }));
    }
  }

  if (allow("attendance_correction")) {
    for (const c of input.corrections ?? []) {
      if (c.orgId !== input.orgId) continue;
      rows.push(presentAttendanceCorrection(c, maps));
    }
  }

  if (allow("onboarding_review")) {
    for (const t of input.onboardingTasks ?? []) {
      if (t.orgId !== input.orgId) continue;
      if (input.openOnly !== false && t.status !== "submitted" && t.status !== "needs_changes") continue;
      rows.push(presentOnboardingReview(t, maps));
    }
  }

  if (allow("payroll_enquiry")) {
    for (const ts of input.timesheets ?? []) {
      if (ts.orgId !== input.orgId) continue;
      if (input.openOnly !== false && ts.status !== "returned" && ts.status !== "submitted") continue;
      rows.push(presentPayrollEnquiry(ts, maps));
    }
  }

  if (allow("recruitment")) {
    for (const r of input.recruitment ?? []) {
      if (r.orgId !== input.orgId) continue;
      rows.push(presentRecruitmentRequest(r, maps));
    }
  }

  const filtered = input.openOnly === false ? rows : rows.filter(isOpenTracked);
  return filtered.sort((a, b) => {
    const ao = isOpenTracked(a) ? 0 : 1;
    const bo = isOpenTracked(b) ? 0 : 1;
    if (ao !== bo) return ao - bo;
    return b.sortAt.localeCompare(a.sortAt);
  });
}
