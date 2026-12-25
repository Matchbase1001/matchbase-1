/**
 * Late and no-show detection, and the morning shift summary. Pure functions.
 * "Late" = a rostered shift started at least `graceMinutes` ago, hasn't ended,
 * and the person hasn't clocked in since shortly before it started.
 */
export interface RosteredShift {
  assignmentId: string;
  employeeId: string;
  startsAt: string;
  endsAt: string;
}

export interface ClockIn {
  employeeId: string;
  kind: string;
  deviceAt: string;
}

/** Clock-ins up to this long before the start count for the shift. */
export const EARLY_CLOCK_IN_MINUTES = 90;
export const LATE_GRACE_MINUTES = 10;

export function lateArrivals(shifts: RosteredShift[], events: ClockIn[], nowMs: number, graceMinutes = LATE_GRACE_MINUTES): (RosteredShift & { minutesLate: number })[] {
  const out: (RosteredShift & { minutesLate: number })[] = [];
  for (const s of shifts) {
    const start = new Date(s.startsAt).getTime();
    const end = new Date(s.endsAt).getTime();
    if (nowMs < start + graceMinutes * 60_000 || nowMs >= end) continue;
    const clockedIn = events.some(
      (e) => e.employeeId === s.employeeId && e.kind === "clock_in" && new Date(e.deviceAt).getTime() >= start - EARLY_CLOCK_IN_MINUTES * 60_000 && new Date(e.deviceAt).getTime() <= nowMs,
    );
    if (!clockedIn) out.push({ ...s, minutesLate: Math.floor((nowMs - start) / 60_000) });
  }
  return out.sort((a, b) => b.minutesLate - a.minutesLate);
}

/** "10am – 6pm" in the workplace's time zone. */
export function shiftTimes(startsAt: string, endsAt: string, timeZone: string): string {
  const f = (iso: string) => new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone }).replace(":00", "").replace(" ", "");
  return `${f(startsAt)} – ${f(endsAt)}`;
}
