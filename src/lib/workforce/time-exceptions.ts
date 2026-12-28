/**
 * Which submitted timesheets need a person to look at them, and which can be
 * approved in one go. Built for large casual teams: clean timesheets (clocked
 * in and out at the venue, sensible length, break taken) are approved in bulk
 * and only the exceptions are shown one by one.
 */
import type { AttendanceEvent, Timesheet } from "@/lib/domain/workforce";
import { unpaidBreakMinutes } from "./timesheet-review";

export type TimeFlag = "location_mismatch" | "location_uncertain" | "no_location" | "manager_entry" | "manual_entry" | "long_shift" | "short_shift" | "no_meal_break" | "pending_correction" | "changed_after_approval";

export const TIME_FLAG_LABEL: Record<TimeFlag, string> = {
  location_mismatch: "Scanned, but phone was elsewhere",
  location_uncertain: "Location unclear",
  no_location: "No location",
  manager_entry: "Entered by a manager",
  manual_entry: "Typed in, not clocked",
  long_shift: "Over 12 hours",
  short_shift: "Under 15 minutes",
  no_meal_break: "No meal break",
  pending_correction: "Correction requested",
  changed_after_approval: "Changed after approval",
};

export const TIME_FLAG_HELP: Record<TimeFlag, string> = {
  location_mismatch: "They scanned the clock-in tablet, but their phone's location was outside the venue at the same moment. Check they were really there.",
  location_uncertain: "The phone's position was too vague to confirm the person was at the venue.",
  no_location: "No phone position was recorded for a clock in or out at a venue that requires one.",
  manager_entry: "A manager clocked this person in or out, so no location was checked.",
  manual_entry: "The hours were typed in rather than clocked at the venue.",
  long_shift: "More than 12 paid hours. Check for a missed clock out.",
  short_shift: "Less than 15 paid minutes. Often a mistaken clock in.",
  no_meal_break: "More than 5 paid hours with no unpaid meal break recorded.",
  pending_correction: "The person asked for a change to these times.",
  changed_after_approval: "Edited after it was approved once.",
};

export const LONG_SHIFT_MINUTES = 12 * 60;
export const SHORT_SHIFT_MINUTES = 15;
export const MEAL_BREAK_AFTER_MINUTES = 5 * 60;
/** Punches this close to a timesheet's start or end belong to it. */
const MATCH_WINDOW_MS = 20 * 60_000;

export function payableMinutes(t: Pick<Timesheet, "startsAt" | "endsAt" | "breaks"> & { unpaidBreakMinutes?: number }): number {
  const span = Math.round((new Date(t.endsAt).getTime() - new Date(t.startsAt).getTime()) / 60_000);
  return Math.max(0, span - unpaidBreakMinutes(t));
}

type Geo = { status?: string; locationStatus?: string } | undefined;
const geoOf = (e: AttendanceEvent): Geo => (e.metadata as { geo?: Geo } | undefined)?.geo;

/** Clock in / clock out punches that produced this timesheet. */
export function punchesFor(t: Timesheet, events: readonly AttendanceEvent[]): AttendanceEvent[] {
  const start = new Date(t.startsAt).getTime();
  const end = new Date(t.endsAt).getTime();
  return events.filter((e) => {
    if (e.employeeId !== t.employeeId || (e.kind !== "clock_in" && e.kind !== "clock_out")) return false;
    const at = new Date(e.deviceAt).getTime();
    return e.kind === "clock_in" ? Math.abs(at - start) <= MATCH_WINDOW_MS : Math.abs(at - end) <= MATCH_WINDOW_MS;
  });
}

export function flagsForTimesheet(args: {
  timesheet: Timesheet;
  events: readonly AttendanceEvent[];
  /** True when the person's workplace has a clock-in area. */
  locationRequired: boolean;
  pendingCorrection?: boolean;
}): TimeFlag[] {
  const t = args.timesheet;
  const flags = new Set<TimeFlag>();
  const punches = punchesFor(t, args.events);
  if (t.source === "manual" || (t.source !== "roster" && punches.length === 0)) flags.add("manual_entry");
  for (const p of punches) {
    const status = geoOf(p)?.status;
    if (status === "kiosk") {
      if (geoOf(p)?.locationStatus === "outside") flags.add("location_mismatch");
    } else if (status === "uncertain") flags.add("location_uncertain");
    else if (status === "manager_entry") flags.add("manager_entry");
    else if (args.locationRequired && (status === undefined || status === "no_location")) flags.add("no_location");
  }
  const mins = payableMinutes(t);
  if (mins > LONG_SHIFT_MINUTES) flags.add("long_shift");
  if (mins < SHORT_SHIFT_MINUTES) flags.add("short_shift");
  if (mins > MEAL_BREAK_AFTER_MINUTES && unpaidBreakMinutes(t) === 0) flags.add("no_meal_break");
  if (args.pendingCorrection) flags.add("pending_correction");
  if (t.lastApprovalSnapshot) flags.add("changed_after_approval");
  return [...flags];
}

/**
 * People still clocked in long after any normal shift: probably forgot to
 * clock out. Their hours don't reach a timesheet until they (or a manager) do.
 */
export function forgottenClockOuts(events: readonly AttendanceEvent[], nowMs: number, afterHours = 14): { employeeId: string; since: string }[] {
  const last = new Map<string, AttendanceEvent>();
  for (const e of events) {
    const prev = last.get(e.employeeId);
    if (!prev || new Date(e.deviceAt).getTime() >= new Date(prev.deviceAt).getTime()) last.set(e.employeeId, e);
  }
  const out: { employeeId: string; since: string }[] = [];
  for (const [employeeId, e] of last) {
    if (e.kind === "clock_out") continue;
    if (nowMs - new Date(e.deviceAt).getTime() > afterHours * 3_600_000) {
      const clockIn = [...events]
        .filter((x) => x.employeeId === employeeId && x.kind === "clock_in" && new Date(x.deviceAt).getTime() <= new Date(e.deviceAt).getTime())
        .sort((a, b) => b.deviceAt.localeCompare(a.deviceAt))[0];
      out.push({ employeeId, since: (clockIn ?? e).deviceAt });
    }
  }
  return out.sort((a, b) => a.since.localeCompare(b.since));
}
