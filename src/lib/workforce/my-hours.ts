/**
 * A staff member's hours by week: what they are rostered to work (accepted
 * and confirmed shifts) against what they actually worked (submitted and
 * approved timesheets), per day and in total. Each shift counts on the local
 * date it starts. Unpaid breaks are left out of both sides.
 */
import { addDaysToDate, zonedParts } from "./intervals";

export interface HoursItem {
  startsAt: string;
  paidMinutes: number;
}

export interface DayHours {
  date: string;
  plannedMinutes: number;
  workedMinutes: number;
  /** Offered shifts the person hasn't answered yet. */
  waitingMinutes: number;
}

export interface WeekHours {
  weekStart: string;
  plannedMinutes: number;
  workedMinutes: number;
  waitingMinutes: number;
  days: DayHours[];
}

export function mondayOf(date: string): string {
  const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addDaysToDate(date, -((wd + 6) % 7));
}

export function weeksOfHours(args: {
  timeZone: string;
  /** Monday of the first week. */
  firstWeek: string;
  weeks: number;
  planned: readonly HoursItem[];
  waiting?: readonly HoursItem[];
  worked: readonly HoursItem[];
}): WeekHours[] {
  const out: WeekHours[] = [];
  const index = new Map<string, DayHours>();
  for (let w = 0; w < args.weeks; w++) {
    const weekStart = addDaysToDate(args.firstWeek, w * 7);
    const days: DayHours[] = [];
    for (let d = 0; d < 7; d++) {
      const day = { date: addDaysToDate(weekStart, d), plannedMinutes: 0, workedMinutes: 0, waitingMinutes: 0 };
      days.push(day);
      index.set(day.date, day);
    }
    out.push({ weekStart, plannedMinutes: 0, workedMinutes: 0, waitingMinutes: 0, days });
  }
  const add = (items: readonly HoursItem[] | undefined, key: "plannedMinutes" | "workedMinutes" | "waitingMinutes") => {
    for (const it of items ?? []) {
      const day = index.get(zonedParts(it.startsAt, args.timeZone).date);
      if (day) day[key] += Math.max(0, Math.round(it.paidMinutes));
    }
  };
  add(args.planned, "plannedMinutes");
  add(args.worked, "workedMinutes");
  add(args.waiting, "waitingMinutes");
  for (const w of out) {
    w.plannedMinutes = w.days.reduce((s, d) => s + d.plannedMinutes, 0);
    w.workedMinutes = w.days.reduce((s, d) => s + d.workedMinutes, 0);
    w.waitingMinutes = w.days.reduce((s, d) => s + d.waitingMinutes, 0);
  }
  return out;
}
