/**
 * Approved hours for one pay period, in the shape every payroll system needs.
 *
 * Hours are split by local calendar date (a shift from Saturday 10pm to
 * Sunday 2am is two hours Saturday and two hours Sunday) and each date gets a
 * pay category: ordinary, Saturday, Sunday or public holiday. Unpaid breaks
 * are taken off the day they happened on. Only approved timesheets count.
 */
import type { Employee, Timesheet } from "@/lib/domain/workforce";
import { addDaysToDate, zonedParts, zonedTimeToUtc } from "@/lib/workforce/intervals";

export type PayCategory = "ordinary" | "saturday" | "sunday" | "public_holiday";
export const PAY_CATEGORIES: PayCategory[] = ["ordinary", "saturday", "sunday", "public_holiday"];
export const PAY_CATEGORY_LABEL: Record<PayCategory, string> = {
  ordinary: "Weekday (ordinary)",
  saturday: "Saturday",
  sunday: "Sunday",
  public_holiday: "Public holiday",
};

export interface PayPeriod {
  /** First day, YYYY-MM-DD, local to timeZone. */
  start: string;
  /** Last day (inclusive). */
  end: string;
  timeZone: string;
}

export interface ShiftLine {
  timesheetId: string;
  date: string;
  /** Local wall-clock "HH:MM". */
  startTime: string;
  endTime: string;
  startsAt: string;
  endsAt: string;
  unpaidBreakMinutes: number;
  payableMinutes: number;
  /** Paid minutes of this shift in each pay category. */
  categoryMinutes: Partial<Record<PayCategory, number>>;
  /** Unpaid breaks as local "HH:MM" pairs, for systems that take break times. */
  breaks: { start: string; end: string }[];
}

export interface DayLine {
  date: string;
  category: PayCategory;
  minutes: number;
}

export interface EmployeePeriodHours {
  employeeId: string;
  fullName: string;
  email: string;
  payrollIds: Employee["payrollIds"];
  days: DayLine[];
  shifts: ShiftLine[];
  totalMinutes: number;
  timesheetIds: string[];
}

export function periodDates(p: PayPeriod): string[] {
  const out: string[] = [];
  for (let d = p.start; d <= p.end; d = addDaysToDate(d, 1)) out.push(d);
  return out;
}

/** UTC instants bounding the period: [start 00:00 local, day after end 00:00 local). */
export function periodBounds(p: PayPeriod): { fromIso: string; toIso: string } {
  return {
    fromIso: zonedTimeToUtc(p.start, 0, p.timeZone).toISOString(),
    toIso: zonedTimeToUtc(addDaysToDate(p.end, 1), 0, p.timeZone).toISOString(),
  };
}

export function categoryFor(date: string, holidays: ReadonlySet<string>): PayCategory {
  if (holidays.has(date)) return "public_holiday";
  const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
  return wd === 6 ? "saturday" : wd === 0 ? "sunday" : "ordinary";
}

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Minutes of [aMs, bMs) that fall on each local date. */
function splitByLocalDate(aMs: number, bMs: number, timeZone: string): Map<string, number> {
  const out = new Map<string, number>();
  let cursor = aMs;
  while (cursor < bMs) {
    const { date } = zonedParts(new Date(cursor), timeZone);
    const nextMidnight = zonedTimeToUtc(addDaysToDate(date, 1), 0, timeZone).getTime();
    const stop = Math.min(bMs, nextMidnight);
    out.set(date, (out.get(date) ?? 0) + (stop - cursor) / 60_000);
    cursor = stop;
  }
  return out;
}

export function buildPeriodHours(args: {
  period: PayPeriod;
  employees: readonly Employee[];
  timesheets: readonly Timesheet[];
  holidays: ReadonlySet<string>;
}): EmployeePeriodHours[] {
  const { period } = args;
  const byEmployee = new Map<string, EmployeePeriodHours>();
  const employees = new Map(args.employees.map((e) => [e.id, e]));

  for (const t of args.timesheets) {
    if (t.status !== "approved") continue;
    const startLocal = zonedParts(t.startsAt, period.timeZone);
    if (startLocal.date < period.start || startLocal.date > period.end) continue;
    const employee = employees.get(t.employeeId);
    if (!employee) continue;

    const a = new Date(t.startsAt).getTime();
    const b = new Date(t.endsAt).getTime();
    if (!(b > a)) continue;
    const unpaid = t.breaks
      .filter((x) => !x.paid)
      .map((x) => [Math.max(a, new Date(x.startsAt).getTime()), Math.min(b, new Date(x.endsAt).getTime())] as const)
      .filter(([x, y]) => y > x);

    const perDate = splitByLocalDate(a, b, period.timeZone);
    for (const [x, y] of unpaid) for (const [d, m] of splitByLocalDate(x, y, period.timeZone)) perDate.set(d, (perDate.get(d) ?? 0) - m);
    // A timesheet that records only a total of unpaid break minutes (no times) loses them from its first day.
    const breakFromTimes = unpaid.reduce((s, [x, y]) => s + (y - x) / 60_000, 0);
    const declared = typeof t.unpaidBreakMinutes === "number" ? t.unpaidBreakMinutes : breakFromTimes;
    const extra = Math.max(0, declared - breakFromTimes);
    if (extra > 0) perDate.set(startLocal.date, (perDate.get(startLocal.date) ?? 0) - extra);

    let rec = byEmployee.get(employee.id);
    if (!rec) {
      rec = { employeeId: employee.id, fullName: employee.fullName, email: employee.email, payrollIds: employee.payrollIds ?? {}, days: [], shifts: [], totalMinutes: 0, timesheetIds: [] };
      byEmployee.set(employee.id, rec);
    }
    let payable = 0;
    const categoryMinutes: Partial<Record<PayCategory, number>> = {};
    for (const [date, raw] of perDate) {
      const minutes = Math.max(0, Math.round(raw));
      if (!minutes) continue;
      payable += minutes;
      const category = categoryFor(date, args.holidays);
      categoryMinutes[category] = (categoryMinutes[category] ?? 0) + minutes;
      const existing = rec.days.find((d) => d.date === date && d.category === category);
      if (existing) existing.minutes += minutes;
      else rec.days.push({ date, category, minutes });
    }
    const endLocal = zonedParts(t.endsAt, period.timeZone);
    rec.shifts.push({
      timesheetId: t.id,
      date: startLocal.date,
      startTime: hhmm(startLocal.minutes),
      endTime: hhmm(endLocal.minutes),
      startsAt: t.startsAt,
      endsAt: t.endsAt,
      unpaidBreakMinutes: Math.round(declared),
      payableMinutes: payable,
      categoryMinutes,
      breaks: unpaid.map(([x, y]) => ({ start: hhmm(zonedParts(new Date(x), period.timeZone).minutes), end: hhmm(zonedParts(new Date(y), period.timeZone).minutes) })),
    });
    rec.totalMinutes += payable;
    rec.timesheetIds.push(t.id);
  }

  const out = [...byEmployee.values()];
  for (const r of out) {
    r.days.sort((x, y) => x.date.localeCompare(y.date) || PAY_CATEGORIES.indexOf(x.category) - PAY_CATEGORIES.indexOf(y.category));
    r.shifts.sort((x, y) => x.startsAt.localeCompare(y.startsAt));
  }
  return out.sort((x, y) => x.fullName.localeCompare(y.fullName));
}

/** Decimal hours with two places, as payroll systems expect ("7.50"). */
export const hoursText = (minutes: number) => (Math.round((minutes / 60) * 100) / 100).toFixed(2);

/** Australian date for files people open in Excel: DD/MM/YYYY. */
export const auDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Monday of the week containing `date`. */
export function weekStart(date: string): string {
  const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addDaysToDate(date, -((wd + 6) % 7));
}
