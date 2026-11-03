import type { EmploymentType } from "@/lib/domain/types";
import type {
  AttendanceCorrection,
  AttendanceEvent,
  AttendanceEventKind,
  AttendanceSessionState,
  Employee,
  ShiftBreak,
} from "@/lib/domain/workforce";

/** Org clocking policy. Unset defaults to casual/part_time only. */
export type AttendanceClockingSettings = {
  requireClocking?: boolean | "casual_part_time_only";
};

export type ClockingEmployee = Pick<Employee, "employmentTypes"> & {
  /** Payroll classification (e.g. "salary", "hourly"). */
  classification?: string;
};

/**
 * Salaried full-time staff are not forced to clock.
 * Default policy requires clocking only for casual / part_time.
 */
export function employeeRequiresClocking(
  employee: ClockingEmployee,
  orgSettings?: AttendanceClockingSettings,
): boolean {
  const types = employee.employmentTypes ?? [];
  const classification = (employee.classification ?? "").trim().toLowerCase();
  const salariedFullTime = types.includes("full_time") && classification === "salary";
  if (salariedFullTime) return false;

  const policy = orgSettings?.requireClocking;
  if (policy === false) return false;
  if (policy === true) return true;
  // default / "casual_part_time_only"
  return types.includes("casual") || types.includes("part_time");
}

export function deriveAttendanceState(events: readonly Pick<AttendanceEvent, "kind" | "deviceAt">[]): AttendanceSessionState {
  if (!events.length) return "not_started";
  const ordered = [...events].sort((a, b) => a.deviceAt.localeCompare(b.deviceAt));
  let state: AttendanceSessionState = "not_started";
  for (const ev of ordered) {
    switch (ev.kind) {
      case "clock_in":
        state = "clocked_in";
        break;
      case "break_start":
        if (state === "clocked_in") state = "on_break";
        break;
      case "break_end":
        if (state === "on_break") state = "clocked_in";
        break;
      case "clock_out":
        if (state === "clocked_in" || state === "on_break") state = "clocked_out";
        break;
    }
  }
  return state;
}

export type AttendanceOpValidation =
  | { ok: true }
  | { ok: false; error: string };

/** Reject impossible transitions (duplicate clock-in, clock-out without in, …). */
export function validateAttendanceOp(state: AttendanceSessionState, kind: AttendanceEventKind): AttendanceOpValidation {
  switch (kind) {
    case "clock_in":
      if (state === "clocked_in" || state === "on_break") {
        return { ok: false, error: "Already clocked in. End the current session before clocking in again." };
      }
      return { ok: true };
    case "break_start":
      if (state !== "clocked_in") {
        return { ok: false, error: "Start break only while clocked in." };
      }
      return { ok: true };
    case "break_end":
      if (state !== "on_break") {
        return { ok: false, error: "End break only while on break." };
      }
      return { ok: true };
    case "clock_out":
      if (state !== "clocked_in") {
        return {
          ok: false,
          error: state === "on_break" ? "End your break before clocking out." : "Clock out requires an open clock-in.",
        };
      }
      return { ok: true };
    default:
      return { ok: false, error: "Unknown attendance action." };
  }
}

/** Open (incomplete) session = events after the last clock_out (or all events if none). */
export function openSessionEvents<T extends Pick<AttendanceEvent, "kind" | "deviceAt">>(events: readonly T[]): T[] {
  const ordered = [...events].sort((a, b) => a.deviceAt.localeCompare(b.deviceAt));
  let start = 0;
  for (let i = 0; i < ordered.length; i++) {
    if (ordered[i]!.kind === "clock_out") start = i + 1;
  }
  return ordered.slice(start);
}

/**
 * Completed session ending at `outIdx` (inclusive): walk back to the matching clock_in.
 */
function sessionSliceEndingAt<T extends Pick<AttendanceEvent, "kind" | "deviceAt">>(
  ordered: readonly T[],
  outIdx: number,
): T[] {
  if (outIdx < 0 || ordered[outIdx]?.kind !== "clock_out") return [];
  let inIdx = -1;
  for (let i = outIdx - 1; i >= 0; i--) {
    if (ordered[i]!.kind === "clock_in") {
      inIdx = i;
      break;
    }
    if (ordered[i]!.kind === "clock_out") break;
  }
  if (inIdx < 0) return [];
  return ordered.slice(inIdx, outIdx + 1);
}

/**
 * Most recent completed session: from a clock_in through its matching clock_out.
 * Used when clock_out lands — openSessionEvents would be empty after that punch.
 */
export function lastCompletedSessionEvents<T extends Pick<AttendanceEvent, "kind" | "deviceAt">>(events: readonly T[]): T[] {
  const ordered = [...events].sort((a, b) => a.deviceAt.localeCompare(b.deviceAt));
  let outIdx = -1;
  for (let i = ordered.length - 1; i >= 0; i--) {
    if (ordered[i]!.kind === "clock_out") {
      outIdx = i;
      break;
    }
  }
  return sessionSliceEndingAt(ordered, outIdx);
}

/**
 * Completed session that contains a specific clock_out event (by id).
 * Retries must reconcile that original session — not a newer completed session.
 */
export function completedSessionForClockOutEvent<T extends Pick<AttendanceEvent, "id" | "kind" | "deviceAt">>(
  events: readonly T[],
  clockOutEventId: string,
): T[] {
  const ordered = [...events].sort((a, b) => a.deviceAt.localeCompare(b.deviceAt));
  const outIdx = ordered.findIndex((e) => e.id === clockOutEventId && e.kind === "clock_out");
  return sessionSliceEndingAt(ordered, outIdx);
}

export type CompletedAttendanceInterval = {
  startsAt: string;
  endsAt: string;
  breaks: ShiftBreak[];
  eventIds: string[];
};

function intervalFromSession(
  session: readonly Pick<AttendanceEvent, "id" | "kind" | "deviceAt" | "breakPaid">[],
): CompletedAttendanceInterval | null {
  if (!session.length) return null;
  const clockIn = session.find((e) => e.kind === "clock_in");
  const clockOut = [...session].reverse().find((e) => e.kind === "clock_out");
  if (!clockIn || !clockOut) return null;
  if (clockOut.deviceAt <= clockIn.deviceAt) return null;

  const breaks: ShiftBreak[] = [];
  let breakStart: (typeof session)[number] | undefined;
  for (const ev of session) {
    if (ev.kind === "break_start") breakStart = ev;
    if (ev.kind === "break_end" && breakStart) {
      if (ev.deviceAt > breakStart.deviceAt) {
        breaks.push({
          startsAt: breakStart.deviceAt,
          endsAt: ev.deviceAt,
          paid: breakStart.breakPaid === true,
        });
      }
      breakStart = undefined;
    }
  }

  return {
    startsAt: clockIn.deviceAt,
    endsAt: clockOut.deviceAt,
    breaks,
    eventIds: session.map((e) => e.id).filter(Boolean),
  };
}

/** Build worked interval from the most recent completed clock_in → clock_out session. */
export function completedIntervalFromEvents(
  events: readonly Pick<AttendanceEvent, "id" | "kind" | "deviceAt" | "breakPaid">[],
): CompletedAttendanceInterval | null {
  return intervalFromSession(lastCompletedSessionEvents(events));
}

/**
 * Build worked interval for the session that ends with a specific clock_out event.
 * Prefer this on idempotent retry so newer sessions do not steal reconciliation.
 */
export function completedIntervalForClockOutEvent(
  events: readonly Pick<AttendanceEvent, "id" | "kind" | "deviceAt" | "breakPaid">[],
  clockOutEventId: string,
): CompletedAttendanceInterval | null {
  return intervalFromSession(completedSessionForClockOutEvent(events, clockOutEventId));
}

export type AttendanceExceptionKind = "open_clock" | "missing_punch" | "pending_correction";

export type AttendanceException = {
  kind: AttendanceExceptionKind;
  employeeId: string;
  employeeName: string;
  detail: string;
  href?: string;
  correctionId?: string;
  assignmentId?: string;
};

export function buildAttendanceExceptions(args: {
  employees: { id: string; fullName: string; orgId: string }[];
  events: AttendanceEvent[];
  corrections: AttendanceCorrection[];
  assignments: { id: string; employeeId: string; orgId: string; startsAt: string; endsAt: string; status: string }[];
  timesheets: { employeeId: string; orgId: string; assignmentId?: string; status: string; startsAt: string; endsAt: string }[];
  orgId: string;
  nowIso?: string;
}): AttendanceException[] {
  const now = args.nowIso ?? new Date().toISOString();
  const out: AttendanceException[] = [];
  const byEmp = new Map(args.employees.filter((e) => e.orgId === args.orgId).map((e) => [e.id, e]));

  for (const [employeeId, emp] of byEmp) {
    const events = args.events.filter((e) => e.orgId === args.orgId && e.employeeId === employeeId);
    const state = deriveAttendanceState(events);
    if (state === "clocked_in" || state === "on_break") {
      const open = openSessionEvents(events);
      const started = open.find((e) => e.kind === "clock_in")?.deviceAt;
      out.push({
        kind: "open_clock",
        employeeId,
        employeeName: emp.fullName,
        detail: started
          ? `${state === "on_break" ? "On break" : "Clocked in"} since ${started.slice(0, 16).replace("T", " ")}`
          : state === "on_break"
            ? "On break (open)"
            : "Open clock",
        href: `/employer/payroll/timesheets/${employeeId}`,
      });
    }
  }

  for (const a of args.assignments) {
    if (a.orgId !== args.orgId || a.status !== "confirmed") continue;
    if (a.endsAt > now) continue;
    const emp = byEmp.get(a.employeeId);
    if (!emp) continue;
    const hasSheet = args.timesheets.some(
      (t) =>
        t.orgId === args.orgId &&
        t.employeeId === a.employeeId &&
        t.status !== "returned" &&
        (t.assignmentId === a.id ||
          (new Date(t.startsAt).getTime() < new Date(a.endsAt).getTime() &&
            new Date(a.startsAt).getTime() < new Date(t.endsAt).getTime())),
    );
    const events = args.events.filter((e) => e.orgId === args.orgId && e.employeeId === a.employeeId);
    const sessionAround = events.some(
      (e) => e.kind === "clock_out" && e.deviceAt >= a.startsAt && e.deviceAt <= a.endsAt,
    );
    if (!hasSheet && !sessionAround) {
      out.push({
        kind: "missing_punch",
        employeeId: a.employeeId,
        employeeName: emp.fullName,
        detail: `Missing punch for shift ending ${a.endsAt.slice(0, 16).replace("T", " ")}`,
        href: `/employer/payroll/timesheets/${a.employeeId}`,
        assignmentId: a.id,
      });
    }
  }

  for (const c of args.corrections) {
    if (c.orgId !== args.orgId || c.status !== "pending") continue;
    const emp = byEmp.get(c.employeeId);
    if (!emp) continue;
    out.push({
      kind: "pending_correction",
      employeeId: c.employeeId,
      employeeName: emp.fullName,
      detail: c.reason.slice(0, 120) || "Correction pending review",
      href: `/employer/payroll/timesheets/${c.employeeId}`,
      correctionId: c.id,
    });
  }

  return out;
}

/** Primary employment type for display / clocking defaults. */
export function primaryEmploymentType(types: EmploymentType[]): EmploymentType | undefined {
  return types[0];
}
