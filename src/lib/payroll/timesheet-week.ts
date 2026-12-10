import type { Timesheet } from "@/lib/domain/workforce";
import { zonedParts } from "@/lib/workforce/intervals";
import { timesheetHours } from "@/lib/payroll/display";

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** Monday 00:00 local (as date string YYYY-MM-DD) for the week containing `iso`. */
export function weekMondayDate(iso: string, timeZone: string): string {
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  try {
    const p = zonedParts(iso, timeZone);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date)) {
      return instant.toISOString().slice(0, 10);
    }
    const d = new Date(`${p.date}T12:00:00.000Z`);
    d.setUTCDate(d.getUTCDate() - p.weekday);
    return d.toISOString().slice(0, 10);
  } catch {
    return instant.toISOString().slice(0, 10);
  }
}

export function weekDates(monday: string): string[] {
  const base = new Date(`${monday}T12:00:00.000Z`);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(base);
    d.setUTCDate(base.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  });
}

/** Default Xero-style earnings rate catalogue for the timesheet picker. */
export const EARNINGS_RATES = [
  "Ordinary hours",
  "Part Time",
  "Part Time After 6pm",
  "Part Time Saturday",
  "Part Time Sunday",
  "Casual Saturday",
  "Casual Sunday",
  "Saturday",
  "Sunday",
  "Public Holiday",
  "After 6pm Mon-Fri",
  "Overtime",
] as const;

/** Xero-style earnings rate: stored label, else inferred from local weekday. */
export function earningsRateForTimesheet(t: Timesheet): string {
  if (t.earningsRate) return t.earningsRate;
  const wd = zonedParts(t.startsAt, t.timezone).weekday;
  if (wd === 5) return "Saturday";
  if (wd === 6) return "Sunday";
  return "Ordinary hours";
}

export function formatDuration(hours: number, format: "decimal" | "hm"): string {
  if (hours <= 0) return "—";
  if (format === "decimal") {
    const r = Math.round(hours * 100) / 100;
    return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/0$/, "");
  }
  const totalMins = Math.round(hours * 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return m === 0 ? `${h}:00` : `${h}:${String(m).padStart(2, "0")}`;
}

export function formatDurationTotal(hours: number, format: "decimal" | "hm"): string {
  if (hours <= 0) return format === "decimal" ? "0 h" : "0:00";
  if (format === "decimal") {
    const r = Math.round(hours * 100) / 100;
    return `${r} h`;
  }
  return formatDuration(hours, "hm");
}

export type WeekGridRow = {
  rate: string;
  /** Hours per Mon..Sun index */
  days: number[];
  total: number;
};

export type WeekGrid = {
  monday: string;
  sunday: string;
  dates: string[];
  dayHeaders: { label: string; date: string; dayNum: number }[];
  rows: WeekGridRow[];
  dayTotals: number[];
  grandTotal: number;
  timesheetIds: string[];
};

/** Clock span, before the unpaid meal is taken off. The week editor edits this figure. */
export function timesheetSpanHours(t: Timesheet): number {
  const ms = new Date(t.endsAt).getTime() - new Date(t.startsAt).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return ms / 3_600_000;
}

export function buildWeekGrid(
  entries: Timesheet[],
  monday: string,
  timeZone: string,
  hours: "payable" | "span" = "payable",
): WeekGrid {
  const dates = weekDates(monday);
  const sunday = dates[6]!;
  const inWeek = entries.filter((t) => {
    const d = zonedParts(t.startsAt, t.timezone || timeZone).date;
    return d >= monday && d <= sunday;
  });

  const byRate = new Map<string, number[]>();
  for (const t of inWeek) {
    const rate = earningsRateForTimesheet(t);
    const days = byRate.get(rate) ?? [0, 0, 0, 0, 0, 0, 0];
    const wd = zonedParts(t.startsAt, t.timezone || timeZone).weekday;
    days[wd] = (days[wd] ?? 0) + (hours === "span" ? timesheetSpanHours(t) : timesheetHours(t));
    byRate.set(rate, days);
  }

  // Stable Xero-ish order: Ordinary → Saturday → Sunday → others alpha
  const order = (r: string) => (r === "Ordinary hours" ? 0 : r === "Saturday" ? 1 : r === "Sunday" ? 2 : 10);
  const rows: WeekGridRow[] = [...byRate.entries()]
    .sort((a, b) => order(a[0]) - order(b[0]) || a[0].localeCompare(b[0]))
    .map(([rate, days]) => ({
      rate,
      days,
      total: days.reduce((s, n) => s + n, 0),
    }));

  const dayTotals = [0, 0, 0, 0, 0, 0, 0].map((_, i) => rows.reduce((s, r) => s + (r.days[i] ?? 0), 0));
  const grandTotal = dayTotals.reduce((s, n) => s + n, 0);

  const dayHeaders = dates.map((date, i) => ({
    label: DAY_LABELS[i]!,
    date,
    dayNum: Number(date.slice(8, 10)),
  }));

  return {
    monday,
    sunday,
    dates,
    dayHeaders,
    rows,
    dayTotals,
    grandTotal,
    timesheetIds: inWeek.map((t) => t.id),
  };
}

export function weekTitle(monday: string, sunday: string): string {
  const a = new Date(`${monday}T12:00:00`);
  const b = new Date(`${sunday}T12:00:00`);
  const sameMonth = a.getMonth() === b.getMonth();
  const left = a.toLocaleDateString("en-AU", { day: "numeric", ...(sameMonth ? {} : { month: "short" }) });
  const right = b.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
  return `${left} – ${right}`;
}

export function weekRangeHeading(monday: string, sunday: string): string {
  const a = new Date(`${monday}T12:00:00`);
  const b = new Date(`${sunday}T12:00:00`);
  const left = a.toLocaleDateString("en-AU", { weekday: "short", day: "numeric" });
  const right = b.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });
  return `${left} – ${right}`;
}
