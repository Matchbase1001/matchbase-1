import { addDaysToDate } from "@/lib/workforce/intervals";
import { localDateInZone } from "@/lib/workforce/pay-rate";
import { weekStart, type PayPeriod } from "./hours";

export const PERIOD_LENGTHS = [7, 14, 28] as const;
export type PeriodLength = (typeof PERIOD_LENGTHS)[number];

/** "?from=2027-02-01&days=7" → a pay period. Defaults to the current week (Monday start) in the organisation's time zone. */
export function periodFromSearch(sp: { from?: string | string[]; days?: string | string[] }, timeZone: string, now = new Date()): PayPeriod & { days: PeriodLength } {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const daysRaw = Number(one(sp.days));
  const days: PeriodLength = (PERIOD_LENGTHS as readonly number[]).includes(daysRaw) ? (daysRaw as PeriodLength) : 7;
  const fromRaw = one(sp.from);
  const valid = fromRaw && /^\d{4}-\d{2}-\d{2}$/.test(fromRaw) && !Number.isNaN(new Date(`${fromRaw}T00:00:00Z`).getTime());
  const start = valid ? fromRaw! : weekStart(localDateInZone(timeZone, now));
  return { start, end: addDaysToDate(start, days - 1), timeZone, days };
}

export function shiftPeriod(p: PayPeriod & { days: number }, by: -1 | 1): string {
  return addDaysToDate(p.start, by * p.days);
}

export function periodLabel(p: PayPeriod): string {
  const fmt = (d: string, withYear: boolean) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-AU", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });
  return `${fmt(p.start, false)} – ${fmt(p.end, true)}`;
}
