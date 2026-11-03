import type { Timesheet, TimesheetSource } from "@/lib/domain/workforce";

/**
 * Canonical payable work-record selection.
 *
 * Planned schedule (assignment) ≠ attendance punches ≠ approved payable time.
 * At most one open (non-returned, unconsumed) timesheet may cover a given
 * assignment. Roster confirmation and clock-out must converge on that row.
 */

export function isOpenPayableTimesheet(t: Pick<Timesheet, "status" | "consumedByPayRunId" | "correctsTimesheetId">): boolean {
  if (t.status === "returned") return false;
  if (t.consumedByPayRunId) return false;
  if (t.correctsTimesheetId) return false;
  return true;
}

/** Prefer an existing open timesheet for the assignment regardless of source. */
export function findOpenTimesheetForAssignment(
  timesheets: readonly Timesheet[],
  args: { employeeId: string; assignmentId: string },
): Timesheet | undefined {
  return timesheets.find(
    (t) =>
      t.employeeId === args.employeeId &&
      t.assignmentId === args.assignmentId &&
      isOpenPayableTimesheet(t),
  );
}

/**
 * When attendance evidence arrives for a rostered shift, attach it to the
 * roster/manual row rather than creating a second payable entry.
 */
export function mergeAttendanceOntoTimesheet(
  existing: Timesheet,
  patch: {
    startsAt: string;
    endsAt: string;
    breaks: Timesheet["breaks"];
    unpaidBreakMinutes?: number;
    attendanceEventIds: string[];
    actorId: string;
    now: string;
    source?: TimesheetSource;
  },
): Timesheet {
  if (existing.reservedByPayRunId || existing.consumedByPayRunId) {
    return existing;
  }
  return {
    ...existing,
    startsAt: patch.startsAt,
    endsAt: patch.endsAt,
    breaks: patch.breaks,
    unpaidBreakMinutes: patch.unpaidBreakMinutes,
    attendanceEventIds: patch.attendanceEventIds,
    // Keep roster provenance when the row started from confirmation; mark attendance once punches exist.
    source: existing.source === "roster" ? "roster" : patch.source ?? existing.source ?? "attendance",
    status: existing.status === "approved" ? "approved" : "submitted",
    submittedBy: patch.actorId,
    revision: existing.revision + 1,
    version: existing.version + 1,
    updatedAt: patch.now,
    unrostered: false,
  };
}

export type PayArrangement = "hourly" | "salaried" | "salary_and_overtime";

export function resolvePayArrangement(employee: {
  payArrangement?: PayArrangement;
  hourlyRateCents?: number;
  salaryCentsWeekly?: number;
  employmentTypes?: string[];
}): PayArrangement | undefined {
  if (employee.payArrangement) return employee.payArrangement;
  // Legacy demo rows: explicit weekly salary field only — never "missing hourly ⇒ salary".
  if (employee.salaryCentsWeekly != null && employee.salaryCentsWeekly > 0) return "salaried";
  return undefined;
}

export function isSalariedArrangement(arrangement: PayArrangement | undefined): boolean {
  return arrangement === "salaried" || arrangement === "salary_and_overtime";
}
