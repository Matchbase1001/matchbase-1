import { zonedParts } from "@/lib/workforce/intervals";

/** Clock actions open this long before a rostered shift starts. */
export const SHIFT_CLOCK_LEAD_MS = 15 * 60 * 1000;

export type ShiftClockGate = "no_shift" | "too_far" | "open";

/** Whether clock, break, and correction actions can be used right now. */
export function shiftClockGate(
  nowMs: number,
  shift: { startsAt: string; endsAt: string } | null | undefined,
  inSession: boolean,
): ShiftClockGate {
  if (!shift?.startsAt || !shift.endsAt) return "no_shift";
  const start = Date.parse(shift.startsAt);
  const end = Date.parse(shift.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return "no_shift";
  if (nowMs + SHIFT_CLOCK_LEAD_MS < start) return "too_far";
  if (inSession) return "open";
  if (nowMs > end) return "too_far";
  return "open";
}

/** `05/12/2026 (Monday)` for a workplace calendar date `YYYY-MM-DD`. */
export function calendarDayLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const date = new Intl.DateTimeFormat("en-AU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }).format(dt);
  const weekday = new Intl.DateTimeFormat("en-AU", { weekday: "long", timeZone: "UTC" }).format(dt);
  return `${date} (${weekday})`;
}

/** Assignment the open clock session belongs to, if the person is still clocked in. */
export function openAttendanceAssignmentId(
  events: { kind: string; assignmentId?: string; shiftAssignmentId?: string }[],
): string | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    if (!event) continue;
    if (event.kind === "clock_out") return undefined;
    if (event.kind === "clock_in") return event.assignmentId ?? event.shiftAssignmentId;
  }
  return undefined;
}

/** Punches stay on the rostered shift's calendar day, not a later device day. */
export function activityDayKey(
  event: { deviceAt: string; assignmentId?: string; shiftAssignmentId?: string },
  assignments: { id: string; startsAt: string }[],
  timeZone: string,
): string {
  const id = event.assignmentId ?? event.shiftAssignmentId;
  const assignment = id ? assignments.find((item) => item.id === id) : undefined;
  return zonedParts(assignment?.startsAt ?? event.deviceAt, timeZone).date;
}
