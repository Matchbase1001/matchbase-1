/**
 * Pure helpers for the employer timesheet review workspace.
 * Planned (roster) ≠ worked (attendance/timesheet) ≠ approved pay.
 */

import type {
  AttendanceCorrection,
  ShiftAssignment,
  ShiftBreak,
  ShiftDemand,
  Timesheet,
} from "@/lib/domain/workforce";
import { formatHours, timesheetFilter, type TimesheetFilter } from "@/lib/payroll/display";
import { zonedParts } from "@/lib/workforce/intervals";

/** Start/end/break deltas within this window still count as “clean” for bulk approve. */
export const CLEAN_VARIANCE_MINUTES = 15;

export type TimesheetReviewQuery = {
  status: TimesheetFilter;
  from?: string;
  to?: string;
  workplace?: string;
  role?: string;
  employeeId?: string;
};

const STATUS_IDS: TimesheetFilter[] = [
  "all",
  "pending",
  "draft",
  "approved",
  "declined",
  "missing",
  "processed",
];

export function parseTimesheetReviewQuery(
  sp: Record<string, string | string[] | undefined>,
): TimesheetReviewQuery {
  const one = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const statusRaw = one("status");
  const normalised = statusRaw === "submitted" ? "pending" : statusRaw;
  const status: TimesheetFilter =
    normalised && STATUS_IDS.includes(normalised as TimesheetFilter) ? (normalised as TimesheetFilter) : "all";
  const from = one("from");
  const to = one("to");
  const workplace = one("workplace")?.trim() || undefined;
  const role = one("role")?.trim() || undefined;
  const employeeId = one("employeeId")?.trim() || undefined;
  return {
    status,
    from: from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : undefined,
    to: to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : undefined,
    workplace,
    role,
    employeeId,
  };
}

/** Build list href preserving filter query state; empty/default values are omitted. */
export function buildTimesheetReviewHref(
  base: string,
  query: TimesheetReviewQuery,
  overrides: Partial<TimesheetReviewQuery> = {},
): string {
  const q = { ...query, ...overrides };
  const sp = new URLSearchParams();
  if (q.status && q.status !== "all") sp.set("status", q.status);
  if (q.from) sp.set("from", q.from);
  if (q.to) sp.set("to", q.to);
  if (q.workplace) sp.set("workplace", q.workplace);
  if (q.role) sp.set("role", q.role);
  if (q.employeeId) sp.set("employeeId", q.employeeId);
  const s = sp.toString();
  return s ? `${base}?${s}` : base;
}

export function unpaidBreakMinutes(t: {
  unpaidBreakMinutes?: number;
  breaks: readonly { startsAt: string; endsAt: string; paid?: boolean }[];
}): number {
  if (t.unpaidBreakMinutes != null) return Math.max(0, t.unpaidBreakMinutes);
  return t.breaks.reduce((sum, b) => {
    if (b.paid) return sum;
    return sum + Math.max(0, Math.round((new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60_000));
  }, 0);
}

export function unpaidBreakMinutesFromShiftBreaks(breaks: readonly ShiftBreak[]): number {
  return breaks.reduce((sum, b) => {
    if (b.paid) return sum;
    return sum + Math.max(0, Math.round((new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60_000));
  }, 0);
}

function payableHoursFromRange(startsAt: string, endsAt: string, unpaidMins: number): number {
  const ms = new Date(endsAt).getTime() - new Date(startsAt).getTime();
  return Math.max(0, (ms - unpaidMins * 60_000) / 3_600_000);
}

export type ScheduledActualComparison = {
  hasSchedule: boolean;
  scheduledStartsAt?: string;
  scheduledEndsAt?: string;
  scheduledBreakMinutes?: number;
  actualStartsAt: string;
  actualEndsAt: string;
  actualBreakMinutes: number;
  /** Actual − scheduled; null when no schedule. */
  startDeltaMinutes: number | null;
  endDeltaMinutes: number | null;
  breakDeltaMinutes: number | null;
  payableHoursScheduled: number | null;
  payableHoursActual: number;
  payableHoursVariance: number | null;
};

function deltaMinutes(actualIso: string, scheduledIso: string): number {
  return Math.round((new Date(actualIso).getTime() - new Date(scheduledIso).getTime()) / 60_000);
}

export function compareScheduledVsActual(args: {
  timesheet: Pick<Timesheet, "startsAt" | "endsAt" | "breaks" | "unpaidBreakMinutes">;
  assignment?: Pick<ShiftAssignment, "startsAt" | "endsAt"> | null;
  shiftBreaks?: readonly ShiftBreak[] | null;
}): ScheduledActualComparison {
  const actualBreakMinutes = unpaidBreakMinutes(args.timesheet);
  const payableHoursActual = payableHoursFromRange(
    args.timesheet.startsAt,
    args.timesheet.endsAt,
    actualBreakMinutes,
  );
  if (!args.assignment) {
    return {
      hasSchedule: false,
      actualStartsAt: args.timesheet.startsAt,
      actualEndsAt: args.timesheet.endsAt,
      actualBreakMinutes,
      startDeltaMinutes: null,
      endDeltaMinutes: null,
      breakDeltaMinutes: null,
      payableHoursScheduled: null,
      payableHoursActual,
      payableHoursVariance: null,
    };
  }
  const scheduledBreakMinutes =
    args.shiftBreaks != null ? unpaidBreakMinutesFromShiftBreaks(args.shiftBreaks) : actualBreakMinutes;
  const payableHoursScheduled = payableHoursFromRange(
    args.assignment.startsAt,
    args.assignment.endsAt,
    scheduledBreakMinutes,
  );
  return {
    hasSchedule: true,
    scheduledStartsAt: args.assignment.startsAt,
    scheduledEndsAt: args.assignment.endsAt,
    scheduledBreakMinutes,
    actualStartsAt: args.timesheet.startsAt,
    actualEndsAt: args.timesheet.endsAt,
    actualBreakMinutes,
    startDeltaMinutes: deltaMinutes(args.timesheet.startsAt, args.assignment.startsAt),
    endDeltaMinutes: deltaMinutes(args.timesheet.endsAt, args.assignment.endsAt),
    breakDeltaMinutes: actualBreakMinutes - scheduledBreakMinutes,
    payableHoursScheduled,
    payableHoursActual,
    payableHoursVariance: Math.round((payableHoursActual - payableHoursScheduled) * 100) / 100,
  };
}

export type TimesheetReviewFlag =
  | "unrostered"
  | "pending_correction"
  | "schedule_variance"
  | "needs_re_review"
  | "returned";

export function timesheetReviewFlags(args: {
  timesheet: Timesheet;
  comparison?: ScheduledActualComparison;
  pendingCorrection?: boolean;
  cleanVarianceMinutes?: number;
}): TimesheetReviewFlag[] {
  const tol = args.cleanVarianceMinutes ?? CLEAN_VARIANCE_MINUTES;
  const flags: TimesheetReviewFlag[] = [];
  const t = args.timesheet;
  if (t.unrostered) flags.push("unrostered");
  if (args.pendingCorrection) flags.push("pending_correction");
  if (t.status === "returned") flags.push("returned");
  if (t.status === "submitted" && t.lastApprovalSnapshot) flags.push("needs_re_review");
  const c = args.comparison;
  if (
    c?.hasSchedule &&
    ((c.startDeltaMinutes != null && Math.abs(c.startDeltaMinutes) > tol) ||
      (c.endDeltaMinutes != null && Math.abs(c.endDeltaMinutes) > tol) ||
      (c.breakDeltaMinutes != null && Math.abs(c.breakDeltaMinutes) > tol) ||
      (c.payableHoursVariance != null && Math.abs(c.payableHoursVariance) * 60 > tol))
  ) {
    flags.push("schedule_variance");
  }
  return flags;
}

/** Submitted sheets with no exception flags are bulk-approvable. */
export function isBulkApproveEligible(args: {
  timesheet: Timesheet;
  comparison?: ScheduledActualComparison;
  pendingCorrection?: boolean;
  cleanVarianceMinutes?: number;
}): boolean {
  if (args.timesheet.status !== "submitted") return false;
  if (args.timesheet.consumedByPayRunId) return false;
  return (
    timesheetReviewFlags({
      timesheet: args.timesheet,
      comparison: args.comparison,
      pendingCorrection: args.pendingCorrection,
      cleanVarianceMinutes: args.cleanVarianceMinutes,
    }).length === 0
  );
}

/** Compact list signal: "+0.50 h", "−0.25 h", "on schedule", or null when no schedule. */
export function compactVarianceSignal(comparison: ScheduledActualComparison): string | null {
  if (!comparison.hasSchedule || comparison.payableHoursVariance == null) return null;
  const v = comparison.payableHoursVariance;
  if (Math.abs(v) < 0.01) return "on schedule";
  const rounded = Math.round(v * 100) / 100;
  const sign = rounded > 0 ? "+" : "−";
  return `${sign}${formatHours(Math.abs(rounded)).replace(" h", "")} h`;
}

export function timesheetMatchesFilters(
  t: Timesheet,
  query: TimesheetReviewQuery,
  timeZone = "Australia/Sydney",
): boolean {
  if (query.employeeId && t.employeeId !== query.employeeId) return false;
  if (query.workplace && t.workplaceLabel.toLowerCase() !== query.workplace.toLowerCase()) return false;
  if (query.role && t.roleTitle.toLowerCase() !== query.role.toLowerCase()) return false;
  if (query.from || query.to) {
    const workDate = zonedParts(t.startsAt, t.timezone || timeZone).date;
    if (query.from && workDate < query.from) return false;
    if (query.to && workDate > query.to) return false;
  }
  if (query.status !== "all" && query.status !== "missing") {
    if (timesheetFilter(t) !== query.status) return false;
  }
  return true;
}

export function formatClockLabel(iso: string | undefined, timeZone: string, fallback = "—"): string {
  if (!iso) return fallback;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleString("en-AU", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

export function formatDeltaMinutes(delta: number | null): string {
  if (delta == null) return "—";
  if (delta === 0) return "0 min";
  const sign = delta > 0 ? "+" : "−";
  return `${sign}${Math.abs(delta)} min`;
}

export type ApprovalDisplay = {
  currentLabel: string;
  historyLine?: string;
  returnReason?: string;
};

export function approvalDisplay(
  t: Timesheet,
  names: { approvedBy?: string; snapshotApprovedBy?: string } = {},
): ApprovalDisplay {
  const bucket = timesheetFilter(t);
  let currentLabel =
    bucket === "processed"
      ? "Processed"
      : bucket === "pending"
        ? "Pending approval"
        : bucket === "declined"
          ? "Returned"
          : t.status === "approved"
            ? "Approved"
            : "Draft";

  if (t.status === "approved" && names.approvedBy) {
    currentLabel = `Approved by ${names.approvedBy}`;
  } else if (t.status === "approved" && t.approvedBy) {
    currentLabel = "Approved";
  }

  let historyLine: string | undefined;
  const snap = t.lastApprovalSnapshot;
  if (snap) {
    const who = names.snapshotApprovedBy ?? "a reviewer";
    historyLine = `Prior approval by ${who} on revision ${snap.revision} revoked ${snap.revokedAt.slice(0, 10)} (${formatClockLabel(snap.startsAt, t.timezone)} – ${formatClockLabel(snap.endsAt, t.timezone)})`;
  } else if (t.status === "approved" && t.approvedBy && t.updatedAt) {
    historyLine = names.approvedBy
      ? `Approved ${t.updatedAt.slice(0, 10)} by ${names.approvedBy}`
      : `Approved ${t.updatedAt.slice(0, 10)}`;
  }

  return {
    currentLabel,
    historyLine,
    returnReason: t.status === "returned" ? t.returnReason : undefined,
  };
}

export type CorrectionDisplay = {
  id: string;
  statusLabel: string;
  reason: string;
  reviewerLine?: string;
  proposedRange?: string;
};

export function correctionDisplay(
  c: AttendanceCorrection,
  timeZone: string,
  reviewerName?: string,
): CorrectionDisplay {
  const statusLabel =
    c.status === "pending" ? "Pending review" : c.status === "approved" ? "Approved" : "Rejected";
  let reviewerLine: string | undefined;
  if (c.status !== "pending" && c.reviewedBy) {
    reviewerLine = reviewerName
      ? `Reviewed by ${reviewerName}${c.updatedAt ? ` · ${c.updatedAt.slice(0, 10)}` : ""}`
      : `Reviewed ${c.updatedAt?.slice(0, 10) ?? ""}`.trim();
    if (c.reviewReason) reviewerLine += ` — ${c.reviewReason}`;
  }
  const proposedRange =
    c.proposedStartsAt || c.proposedEndsAt
      ? `${formatClockLabel(c.proposedStartsAt, timeZone)} – ${formatClockLabel(c.proposedEndsAt, timeZone)}`
      : undefined;
  return {
    id: c.id,
    statusLabel,
    reason: c.reason || "Correction",
    reviewerLine,
    proposedRange,
  };
}

export function resolveScheduleContext(
  t: Timesheet,
  assignments: readonly ShiftAssignment[],
  shifts: readonly ShiftDemand[],
): { assignment?: ShiftAssignment; shift?: ShiftDemand; comparison: ScheduledActualComparison } {
  const assignment = t.assignmentId
    ? assignments.find((a) => a.id === t.assignmentId)
    : undefined;
  const shift = assignment ? shifts.find((s) => s.id === assignment.shiftId) : undefined;
  const comparison = compareScheduledVsActual({
    timesheet: t,
    assignment,
    shiftBreaks: shift?.breaks,
  });
  return { assignment, shift, comparison };
}
