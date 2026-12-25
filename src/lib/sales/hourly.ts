import type { StaffingDay, StaffingNeed, StaffingPlan, Weekday } from "@/lib/domain/types";
import { AUTO_ROSTER_WEEKDAYS, emptyStaffingPlan } from "@/lib/workforce/auto-roster";
import { addDaysToDate, zonedParts } from "@/lib/workforce/intervals";

/**
 * Sales by hour, from the point-of-sale system (Square). Pure functions:
 * bucketing payments into local hours, a typical week, staff suggestions and
 * wages as a share of sales.
 */

/** Net sales in one local hour at one shop. */
export interface HourlySales {
  locationId: string;
  /** YYYY-MM-DD in the shop's time zone. */
  date: string;
  /** 0–23, local. */
  hour: number;
  cents: number;
  count: number;
}

export interface SalePayment {
  at: string;
  cents: number;
}

/** Adds payments up by local date and hour. */
export function bucketPayments(locationId: string, payments: SalePayment[], timeZone: string): HourlySales[] {
  const map = new Map<string, HourlySales>();
  for (const p of payments) {
    const { date, minutes } = zonedParts(p.at, timeZone);
    const hour = Math.floor(minutes / 60);
    const key = `${date}|${hour}`;
    const row = map.get(key) ?? { locationId, date, hour, cents: 0, count: 0 };
    row.cents += p.cents;
    row.count += p.cents > 0 ? 1 : 0;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date) || a.hour - b.hour);
}

export function weekdayOf(date: string): Weekday {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return AUTO_ROSTER_WEEKDAYS[(d + 6) % 7]!;
}

export const sumCents = (rows: Pick<HourlySales, "cents">[]) => rows.reduce((t, r) => t + r.cents, 0);

/** Sales between two dates (inclusive). */
export function salesBetween(rows: HourlySales[], from: string, to: string): number {
  return sumCents(rows.filter((r) => r.date >= from && r.date <= to));
}

/** Average sales for each weekday and hour, over the full weeks before `beforeMonday` that had any sales. */
export interface WeekProfile {
  /** cents[weekday][hour] */
  cents: Record<Weekday, number[]>;
  weeksUsed: number;
}

export function typicalWeek(rows: HourlySales[], beforeMonday: string, weeks = 6): WeekProfile {
  const cents = Object.fromEntries(AUTO_ROSTER_WEEKDAYS.map((d) => [d, Array<number>(24).fill(0)])) as Record<Weekday, number[]>;
  let used = 0;
  for (let w = 1; w <= weeks; w++) {
    const mon = addDaysToDate(beforeMonday, -7 * w);
    const sun = addDaysToDate(mon, 6);
    const weekRows = rows.filter((r) => r.date >= mon && r.date <= sun);
    if (!weekRows.length) continue;
    used++;
    for (const r of weekRows) cents[weekdayOf(r.date)][r.hour]! += r.cents;
  }
  if (used) for (const d of AUTO_ROSTER_WEEKDAYS) cents[d] = cents[d].map((c) => Math.round(c / used));
  return { cents, weeksUsed: used };
}

export const profileTotal = (p: WeekProfile) => AUTO_ROSTER_WEEKDAYS.reduce((t, d) => t + p.cents[d].reduce((a, b) => a + b, 0), 0);

export interface StaffingFromSales {
  /** Sales one person on the floor can handle in an hour. */
  salesPerStaffHourCents: number;
  /** Fewest people while open. */
  minStaff: number;
  /** Most people the suggestion will ask for in one hour. */
  maxStaff?: number;
}

export const DEFAULT_SALES_TARGET: StaffingFromSales = { salesPerStaffHourCents: 15000, minStaff: 1, maxStaff: 12 };

/** People needed for each hour of a typical week. Hours the shop is closed are 0. */
export function staffPerHour(p: WeekProfile, opts: StaffingFromSales, openHours?: (day: Weekday) => { open: number; close: number } | null): Record<Weekday, number[]> {
  const out = {} as Record<Weekday, number[]>;
  for (const d of AUTO_ROSTER_WEEKDAYS) {
    const hours = openHours?.(d);
    out[d] = p.cents[d].map((c, h) => {
      const open = hours ? h * 60 >= hours.open && h * 60 < hours.close : c > 0;
      if (!open) return 0;
      const need = Math.ceil(c / Math.max(1, opts.salesPerStaffHourCents));
      return Math.min(opts.maxStaff ?? 99, Math.max(opts.minStaff, need));
    });
  }
  return out;
}

/** Joins hours with the same headcount into staffing-need blocks. */
export function needsFromHours(people: number[]): StaffingNeed[] {
  const needs: StaffingNeed[] = [];
  for (let h = 0; h < 24; h++) {
    const n = people[h] ?? 0;
    if (!n) continue;
    const last = needs[needs.length - 1];
    if (last && last.end === h * 60 && last.people === n) last.end += 60;
    else needs.push({ start: h * 60, end: h * 60 + 60, people: n });
  }
  return needs;
}

/**
 * A staffing plan whose needs follow sales. Opening hours, shift rules and the
 * role title come from the current plan; days the current plan has no hours for
 * take their hours from when sales happen.
 */
export function planFromSales(current: StaffingPlan | null | undefined, p: WeekProfile, opts: StaffingFromSales): StaffingPlan {
  const base = current ?? emptyStaffingPlan();
  const hoursOf = (d: Weekday) => {
    const day = base.days[d];
    if (day?.open != null && day.close != null) return { open: day.open, close: day.close };
    const sold = p.cents[d].map((c, h) => (c > 0 ? h : -1)).filter((h) => h >= 0);
    return sold.length ? { open: sold[0]! * 60, close: (sold[sold.length - 1]! + 1) * 60 } : null;
  };
  const perHour = staffPerHour(p, opts, hoursOf);
  const days = {} as Record<Weekday, StaffingDay>;
  for (const d of AUTO_ROSTER_WEEKDAYS) {
    const h = hoursOf(d);
    days[d] = h ? { open: h.open, close: h.close, needs: needsFromHours(perHour[d]) } : { open: null, close: null, needs: [] };
  }
  return { ...base, days };
}

/** Wages as a percentage of sales, one decimal. Null without sales. */
export function wagePercent(wagesCents: number, salesCents: number): number | null {
  if (salesCents <= 0) return null;
  return Math.round((wagesCents / salesCents) * 1000) / 10;
}

/** Plain-language read of a wage percentage for retail. */
export function wageBand(pct: number | null): "none" | "lean" | "healthy" | "high" {
  if (pct == null) return "none";
  if (pct < 12) return "lean";
  if (pct <= 22) return "healthy";
  return "high";
}

/** Everything the sales screens show for one workplace and week. */
export interface SalesWeekView {
  weekMonday: string;
  /** Actual sales per day of the chosen week (null for days still to come). */
  days: { date: string; weekday: Weekday; actualCents: number | null; typicalCents: number }[];
  actualCents: number;
  /** Typical full week from recent weeks; the forecast for weeks to come. */
  typicalCents: number;
  /** Actual so far, plus typical for days not finished yet. */
  forecastCents: number;
  lastWeekCents: number;
  weeksUsed: number;
  /** Average sales per weekday and hour. */
  heat: Record<Weekday, number[]>;
  /** People suggested per weekday and hour at the target. */
  people: Record<Weekday, number[]>;
  busiest: { weekday: Weekday; hour: number; cents: number } | null;
}

export function salesWeekView(rows: HourlySales[], weekMonday: string, today: string, opts: StaffingFromSales, openHours?: (d: Weekday) => { open: number; close: number } | null): SalesWeekView {
  const profile = typicalWeek(rows, weekMonday <= today ? weekMonday : addDaysToDate(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7)), 6);
  const days = AUTO_ROSTER_WEEKDAYS.map((wd, i) => {
    const date = addDaysToDate(weekMonday, i);
    const typicalCents = profile.cents[wd].reduce((a, b) => a + b, 0);
    const actualCents = date < today ? salesBetween(rows, date, date) : date === today ? salesBetween(rows, date, date) : null;
    return { date, weekday: wd, actualCents, typicalCents };
  });
  const actualCents = days.reduce((t, d) => t + (d.actualCents ?? 0), 0);
  const typicalCents = profileTotal(profile);
  const forecastCents = days.reduce((t, d) => t + (d.date < today ? (d.actualCents ?? 0) : d.date === today ? Math.max(d.actualCents ?? 0, d.typicalCents) : d.typicalCents), 0);
  const lastMon = addDaysToDate(weekMonday, -7);
  let busiest: SalesWeekView["busiest"] = null;
  for (const wd of AUTO_ROSTER_WEEKDAYS)
    profile.cents[wd].forEach((c, h) => {
      if (c > 0 && (!busiest || c > busiest.cents)) busiest = { weekday: wd, hour: h, cents: c };
    });
  return {
    weekMonday,
    days,
    actualCents,
    typicalCents,
    forecastCents,
    lastWeekCents: salesBetween(rows, lastMon, addDaysToDate(lastMon, 6)),
    weeksUsed: profile.weeksUsed,
    heat: profile.cents,
    people: staffPerHour(profile, opts, openHours),
    busiest,
  };
}
