import type { ShiftBreak, Timesheet, TimesheetSource } from "@/lib/domain/workforce";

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

function normalizeBreaks(breaks: readonly ShiftBreak[] | undefined): string {
  const list = [...(breaks ?? [])]
    .map((b) => ({
      startsAt: b.startsAt,
      endsAt: b.endsAt,
      paid: !!b.paid,
    }))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.endsAt.localeCompare(b.endsAt));
  return JSON.stringify(list);
}

/** Calculation-relevant payable inputs (not mere evidence attachment). */
export function payableInputsFingerprint(
  t: Pick<Timesheet, "startsAt" | "endsAt" | "breaks" | "unpaidBreakMinutes" | "earningsRate">,
): string {
  return [
    t.startsAt,
    t.endsAt,
    String(t.unpaidBreakMinutes ?? 0),
    t.earningsRate ?? "",
    normalizeBreaks(t.breaks),
  ].join("|");
}

export function payableInputsEqual(
  a: Pick<Timesheet, "startsAt" | "endsAt" | "breaks" | "unpaidBreakMinutes" | "earningsRate">,
  b: Pick<Timesheet, "startsAt" | "endsAt" | "breaks" | "unpaidBreakMinutes" | "earningsRate">,
): boolean {
  return payableInputsFingerprint(a) === payableInputsFingerprint(b);
}

export type MergeAttendanceOutcome =
  | "updated"
  | "unchanged_evidence"
  | "approval_revoked"
  | "blocked_consumed"
  | "blocked_reserved_applied";

export type MergeAttendanceResult = {
  timesheet: Timesheet;
  outcome: MergeAttendanceOutcome;
  /** Draft pay run that must be marked needs_recalculation (reservation cleared). */
  invalidatedPayRunId?: string;
};

/**
 * When attendance evidence arrives for a rostered shift, attach it to the
 * roster/manual row rather than creating a second payable entry.
 *
 * Approved + calculation-relevant change → submitted (approval snapshot retained).
 * Consumed/finalised → unchanged (caller must use a linked correction).
 * Reserved draft → apply change, clear reservation, invalidate draft.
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
    earningsRate?: string;
  },
): MergeAttendanceResult {
  if (existing.consumedByPayRunId) {
    return { timesheet: existing, outcome: "blocked_consumed" };
  }

  const nextInputs = {
    startsAt: patch.startsAt,
    endsAt: patch.endsAt,
    breaks: patch.breaks,
    unpaidBreakMinutes: patch.unpaidBreakMinutes,
    earningsRate: patch.earningsRate ?? existing.earningsRate,
  };
  const inputsChanged = !payableInputsEqual(existing, nextInputs);
  const eventIds = [...new Set([...(existing.attendanceEventIds ?? []), ...patch.attendanceEventIds])];
  const evidenceOnly = !inputsChanged;
  const newEvidenceAttached =
    eventIds.length > (existing.attendanceEventIds ?? []).length ||
    eventIds.some((id) => !(existing.attendanceEventIds ?? []).includes(id));

  if (evidenceOnly) {
    // Planned draft + completed work evidence → submit for review (exact-match hours still count as worked).
    if (existing.status === "draft" && newEvidenceAttached) {
      const source: TimesheetSource | undefined =
        existing.source === "roster" ? "roster" : patch.source ?? existing.source ?? "attendance";
      return {
        timesheet: {
          ...existing,
          attendanceEventIds: eventIds,
          source,
          status: "submitted",
          submittedBy: patch.actorId,
          revision: existing.revision + 1,
          version: existing.version + 1,
          updatedAt: patch.now,
          unrostered: false,
        },
        outcome: "updated",
      };
    }
    const sameEvents = !newEvidenceAttached;
    if (sameEvents) {
      return { timesheet: existing, outcome: "unchanged_evidence" };
    }
    // Approved (or other non-draft) + unchanged payable inputs: attach evidence only; keep approval.
    return {
      timesheet: {
        ...existing,
        attendanceEventIds: eventIds,
        updatedAt: patch.now,
        version: existing.version + 1,
      },
      outcome: "unchanged_evidence",
    };
  }

  const wasApproved = existing.status === "approved";
  const reservedId = existing.reservedByPayRunId;
  const source: TimesheetSource | undefined =
    existing.source === "roster" ? "roster" : patch.source ?? existing.source ?? "attendance";

  const timesheet: Timesheet = {
    ...existing,
    startsAt: patch.startsAt,
    endsAt: patch.endsAt,
    breaks: patch.breaks,
    unpaidBreakMinutes: patch.unpaidBreakMinutes,
    earningsRate: nextInputs.earningsRate,
    attendanceEventIds: eventIds,
    source,
    status: "submitted",
    submittedBy: patch.actorId,
    approvedBy: undefined,
    lastApprovalSnapshot: wasApproved
      ? {
          approvedBy: existing.approvedBy ?? existing.submittedBy,
          revision: existing.revision,
          startsAt: existing.startsAt,
          endsAt: existing.endsAt,
          unpaidBreakMinutes: existing.unpaidBreakMinutes,
          earningsRate: existing.earningsRate,
          revokedAt: patch.now,
        }
      : existing.lastApprovalSnapshot,
    reservedByPayRunId: undefined,
    revision: existing.revision + 1,
    version: existing.version + 1,
    updatedAt: patch.now,
    unrostered: false,
  };

  if (wasApproved) {
    return {
      timesheet,
      outcome: "approval_revoked",
      invalidatedPayRunId: reservedId,
    };
  }
  if (reservedId) {
    return {
      timesheet,
      outcome: "blocked_reserved_applied",
      invalidatedPayRunId: reservedId,
    };
  }
  return { timesheet, outcome: "updated" };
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
