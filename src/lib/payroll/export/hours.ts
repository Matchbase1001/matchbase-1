/**
 * Approved hours for one pay period, in the shape every payroll system needs.
 *
 * Paid time is split by local calendar date and by the award the workplace
 * runs under, so each hour lands in the pay category the payroll system pays
 * at a different rate:
 *  - General Retail Industry Award (MA000004): Monday to Friday after 6pm,
 *    Saturday, Sunday, public holiday.
 *  - Hospitality (MA000009): Monday to Friday 7pm to midnight and midnight
 *    to 7am, Saturday, Sunday, public holiday.
 *  - Restaurants (MA000119): Monday to Friday 10pm to midnight and midnight
 *    to 6am, Saturday, Sunday, public holiday.
 *  - Overtime: time past the weekly ordinary hours (38) or past the award's
 *    daily limit. The first hours of overtime in a shift, later hours (and
 *    any overtime on a Sunday), and overtime on a public holiday are kept
 *    apart because awards pay them differently.
 * Rates themselves stay in the payroll system (each category maps to an
 * earnings rate / pay category there). Unpaid breaks are taken off where they
 * happened. Only approved timesheets count.
 */
import type { Employee, Timesheet } from "@/lib/domain/workforce";
import { addDaysToDate, zonedParts, zonedTimeToUtc } from "@/lib/workforce/intervals";

export type PayCategory =
  | "ordinary"
  | "evening"
  | "night"
  | "saturday"
  | "sunday"
  | "public_holiday"
  | "overtime"
  | "overtime_extended"
  | "public_holiday_overtime";
export const PAY_CATEGORIES: PayCategory[] = ["ordinary", "evening", "night", "saturday", "sunday", "public_holiday", "overtime", "overtime_extended", "public_holiday_overtime"];
/** The four categories every award uses; the rest only appear when the hours need them. */
export const CORE_PAY_CATEGORIES: PayCategory[] = ["ordinary", "saturday", "sunday", "public_holiday"];
export const PAY_CATEGORY_LABEL: Record<PayCategory, string> = {
  ordinary: "Weekday (ordinary)",
  evening: "Weekday evening",
  night: "Weekday late night / early morning",
  saturday: "Saturday",
  sunday: "Sunday",
  public_holiday: "Public holiday",
  overtime: "Overtime (first hours)",
  overtime_extended: "Overtime (later hours and Sundays)",
  public_holiday_overtime: "Public holiday overtime",
};

/** How an award splits hours. Times are minutes after local midnight. */
export interface AwardHourRules {
  award: "MA000004" | "MA000009" | "MA000119" | null;
  label: string;
  /** Monday–Friday from this time until midnight is "evening". */
  eveningFrom?: number;
  /** Monday–Friday from midnight until this time is "night". */
  nightUntil?: number;
  /** What the evening and night windows are, in words. */
  eveningText?: string;
  nightText?: string;
  weeklyOrdinaryMinutes: number;
  /** Paid minutes in one shift before overtime starts. */
  dailyOrdinaryMinutes?: number;
  /** Once a week one shift may run this long before overtime (retail's 11-hour day). */
  longDayMinutes?: number;
  /** Overtime minutes in a shift paid at the first overtime rate. */
  overtimeFirstMinutes: number;
}

export const AWARD_HOUR_RULES: Record<"retail" | "hospitality" | "restaurants" | "other", AwardHourRules> = {
  retail: {
    award: "MA000004",
    label: "General Retail Industry Award (MA000004)",
    eveningFrom: 18 * 60,
    eveningText: "Monday to Friday after 6pm",
    weeklyOrdinaryMinutes: 38 * 60,
    dailyOrdinaryMinutes: 9 * 60,
    longDayMinutes: 11 * 60,
    overtimeFirstMinutes: 3 * 60,
  },
  hospitality: {
    award: "MA000009",
    label: "Hospitality Industry (General) Award (MA000009)",
    eveningFrom: 19 * 60,
    nightUntil: 7 * 60,
    eveningText: "Monday to Friday 7pm to midnight",
    nightText: "Monday to Friday midnight to 7am",
    weeklyOrdinaryMinutes: 38 * 60,
    dailyOrdinaryMinutes: 11.5 * 60,
    overtimeFirstMinutes: 2 * 60,
  },
  restaurants: {
    award: "MA000119",
    label: "Restaurant Industry Award (MA000119)",
    eveningFrom: 22 * 60,
    nightUntil: 6 * 60,
    eveningText: "Monday to Friday 10pm to midnight",
    nightText: "Monday to Friday midnight to 6am",
    weeklyOrdinaryMinutes: 38 * 60,
    dailyOrdinaryMinutes: 11.5 * 60,
    overtimeFirstMinutes: 2 * 60,
  },
  other: { award: null, label: "No award set", weeklyOrdinaryMinutes: 38 * 60, overtimeFirstMinutes: 3 * 60 },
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
  /** Award the shift was split under (null when none is set). */
  award: AwardHourRules["award"];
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
  /** Casuals map to their own pay items when the organisation set them. */
  casual: boolean;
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

/** Category of a moment from its local date and time of day. */
export function categoryAt(date: string, minuteOfDay: number, holidays: ReadonlySet<string>, rules: AwardHourRules): PayCategory {
  const day = categoryFor(date, holidays);
  if (day !== "ordinary") return day;
  if (rules.nightUntil != null && minuteOfDay < rules.nightUntil) return "night";
  if (rules.eveningFrom != null && minuteOfDay >= rules.eveningFrom) return "evening";
  return "ordinary";
}

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

interface Piece {
  date: string;
  category: PayCategory;
  minutes: number;
}

/** [aMs, bMs) cut at local midnights and at the award's evening / night boundaries. */
function splitPaid(aMs: number, bMs: number, timeZone: string, holidays: ReadonlySet<string>, rules: AwardHourRules): Piece[] {
  const out: Piece[] = [];
  let cursor = aMs;
  const marks = [rules.nightUntil, rules.eveningFrom].filter((m): m is number => m != null).sort((x, y) => x - y);
  while (cursor < bMs) {
    const { date, minutes } = zonedParts(new Date(cursor), timeZone);
    const nextMidnight = zonedTimeToUtc(addDaysToDate(date, 1), 0, timeZone).getTime();
    const nextMark = marks.find((m) => m > minutes);
    const markMs = nextMark != null ? zonedTimeToUtc(date, nextMark, timeZone).getTime() : Infinity;
    const stop = Math.min(bMs, nextMidnight, markMs > cursor ? markMs : Infinity);
    out.push({ date, category: categoryAt(date, minutes, holidays, rules), minutes: (stop - cursor) / 60_000 });
    cursor = stop;
  }
  return out;
}

function mondayOfDate(date: string): string {
  const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addDaysToDate(date, -((wd + 6) % 7));
}

export function buildPeriodHours(args: {
  period: PayPeriod;
  employees: readonly Employee[];
  timesheets: readonly Timesheet[];
  holidays: ReadonlySet<string>;
  /** Award rules for a timesheet (by its workplace). Defaults to no award: weekend, holiday and 38-hour overtime only. */
  rulesFor?: (t: Timesheet) => AwardHourRules;
  /** Split out overtime. On by default. */
  overtime?: boolean;
}): EmployeePeriodHours[] {
  const { period } = args;
  const byEmployee = new Map<string, EmployeePeriodHours>();
  const employees = new Map(args.employees.map((e) => [e.id, e]));
  const withOvertime = args.overtime !== false;
  // Per person: ordinary minutes used in each week, and whether the long day was used.
  const weekUse = new Map<string, { ordinary: number; longDayUsed: boolean }>();

  const sheets = args.timesheets.filter((t) => t.status === "approved").sort((x, y) => x.startsAt.localeCompare(y.startsAt));
  for (const t of sheets) {
    const startLocal = zonedParts(t.startsAt, period.timeZone);
    if (startLocal.date < period.start || startLocal.date > period.end) continue;
    const employee = employees.get(t.employeeId);
    if (!employee) continue;
    const rules = args.rulesFor?.(t) ?? AWARD_HOUR_RULES.other;

    const a = new Date(t.startsAt).getTime();
    const b = new Date(t.endsAt).getTime();
    if (!(b > a)) continue;
    const unpaid = t.breaks
      .filter((x) => !x.paid)
      .map((x) => [Math.max(a, new Date(x.startsAt).getTime()), Math.min(b, new Date(x.endsAt).getTime())] as const)
      .filter(([x, y]) => y > x)
      .sort((x, y) => x[0] - y[0]);

    // Paid stretches: the shift minus unpaid breaks with times.
    const paid: [number, number][] = [];
    let from = a;
    for (const [x, y] of unpaid) {
      if (x > from) paid.push([from, x]);
      from = Math.max(from, y);
    }
    if (b > from) paid.push([from, b]);
    let pieces = paid.flatMap(([x, y]) => splitPaid(x, y, period.timeZone, args.holidays, rules));

    // A timesheet that records only a total of unpaid break minutes (no times) loses them from its first paid time.
    const breakFromTimes = unpaid.reduce((s, [x, y]) => s + (y - x) / 60_000, 0);
    const declared = typeof t.unpaidBreakMinutes === "number" ? t.unpaidBreakMinutes : breakFromTimes;
    let extra = Math.max(0, declared - breakFromTimes);
    for (const p of pieces) {
      if (extra <= 0) break;
      const take = Math.min(p.minutes, extra);
      p.minutes -= take;
      extra -= take;
    }
    pieces = pieces.filter((p) => p.minutes > 0.0001);

    // Overtime: past the weekly ordinary hours, or past the daily limit for this shift.
    if (withOvertime) {
      const key = `${employee.id}|${mondayOfDate(startLocal.date)}`;
      const use = weekUse.get(key) ?? { ordinary: 0, longDayUsed: false };
      const shiftPaid = pieces.reduce((s, p) => s + p.minutes, 0);
      let dailyCap = rules.dailyOrdinaryMinutes ?? Infinity;
      if (rules.longDayMinutes && shiftPaid > dailyCap && !use.longDayUsed) {
        dailyCap = rules.longDayMinutes;
        use.longDayUsed = true;
      }
      let shiftOrdinary = 0;
      let overtimeSoFar = 0;
      const next: Piece[] = [];
      for (const p of pieces) {
        let left = p.minutes;
        while (left > 0.0001) {
          const room = Math.min(rules.weeklyOrdinaryMinutes - use.ordinary, dailyCap - shiftOrdinary);
          if (room > 0.0001) {
            const take = Math.min(left, room);
            next.push({ ...p, minutes: take });
            use.ordinary += take;
            shiftOrdinary += take;
            left -= take;
            continue;
          }
          let category: PayCategory;
          let take = left;
          if (p.category === "public_holiday") category = "public_holiday_overtime";
          else if (p.category === "sunday") category = "overtime_extended";
          else if (overtimeSoFar < rules.overtimeFirstMinutes) {
            category = "overtime";
            take = Math.min(left, rules.overtimeFirstMinutes - overtimeSoFar);
          } else category = "overtime_extended";
          next.push({ date: p.date, category, minutes: take });
          overtimeSoFar += take;
          left -= take;
        }
      }
      weekUse.set(key, use);
      pieces = next;
    }

    let rec = byEmployee.get(employee.id);
    if (!rec) {
      rec = {
        employeeId: employee.id,
        fullName: employee.fullName,
        email: employee.email,
        payrollIds: employee.payrollIds ?? {},
        casual: (employee.employmentTypes ?? []).includes("casual"),
        days: [],
        shifts: [],
        totalMinutes: 0,
        timesheetIds: [],
      };
      byEmployee.set(employee.id, rec);
    }
    // Merge pieces by date and category, then round each to whole minutes.
    const merged = new Map<string, number>();
    for (const p of pieces) merged.set(`${p.date}|${p.category}`, (merged.get(`${p.date}|${p.category}`) ?? 0) + p.minutes);
    let payable = 0;
    const categoryMinutes: Partial<Record<PayCategory, number>> = {};
    for (const [k, raw] of merged) {
      const minutes = Math.max(0, Math.round(raw));
      if (!minutes) continue;
      const [date, category] = k.split("|") as [string, PayCategory];
      payable += minutes;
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
      award: rules.award,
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

/** Categories that appear in these hours (always the four core ones), in pay-slip order. */
export function usedCategories(hours: readonly EmployeePeriodHours[]): PayCategory[] {
  const seen = new Set<PayCategory>(CORE_PAY_CATEGORIES);
  for (const h of hours) for (const d of h.days) seen.add(d.category);
  return PAY_CATEGORIES.filter((c) => seen.has(c));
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
