import type { PayRun, PaySchedule, Timesheet } from "@/lib/domain/workforce";
import { nextPaymentDate } from "@/lib/payroll/display";
import { zonedParts } from "@/lib/workforce/intervals";

/** Inclusive calendar dates for one pay period, plus the payday. */
export type PayPeriodDates = { start: string; end: string; payDate: string };

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export function addCalendarDays(iso: string, days: number): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function weekdayName(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return WEEKDAY_NAMES[d.getDay()] ?? "Friday";
}

export function daysBetween(start: string, end: string): number {
  const ms = new Date(`${end.slice(0, 10)}T12:00:00`).getTime() - new Date(`${start.slice(0, 10)}T12:00:00`).getTime();
  return Math.round(ms / 86_400_000);
}

/** Same day-of-month, or the last day of the target month when that day does not exist. */
export function addMonthsClamped(iso: string, months: number): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  const day = d.getDate();
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, last));
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, "0");
  const dd = String(target.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}

function startAt(origin: string, frequency: PaySchedule["frequency"], index: number): string {
  if (frequency === "monthly") return addMonthsClamped(origin, index);
  const step = frequency === "fortnightly" ? 14 : 7;
  return addCalendarDays(origin, index * step);
}

/** One period on a calendar that repeats from its first start and payment dates. */
export function payPeriodAt(
  schedule: Pick<PaySchedule, "frequency" | "periodAnchor" | "paymentAnchor">,
  index: number,
): PayPeriodDates | null {
  if (!schedule.periodAnchor || !schedule.paymentAnchor) return null;
  const origin = schedule.periodAnchor.slice(0, 10);
  const firstEnd = addCalendarDays(startAt(origin, schedule.frequency, 1), -1);
  const lag = daysBetween(firstEnd, schedule.paymentAnchor.slice(0, 10));
  const start = startAt(origin, schedule.frequency, index);
  const end = addCalendarDays(startAt(origin, schedule.frequency, index + 1), -1);
  return { start, end, payDate: addCalendarDays(end, lag) };
}

export function periodEnding(frequency: PaySchedule["frequency"], start: string): string {
  return addCalendarDays(startAt(start.slice(0, 10), frequency, 1), -1);
}

function nextAnchoredPeriod(schedule: PaySchedule, today: string): PayPeriodDates | null {
  for (let index = 0; index < 240; index++) {
    const period = payPeriodAt(schedule, index);
    if (!period) return null;
    if (period.payDate >= today) return period;
  }
  return null;
}

function anchoredPeriodContaining(schedule: PaySchedule, workDate: string): PayPeriodDates | null {
  const date = workDate.slice(0, 10);
  const origin = schedule.periodAnchor!.slice(0, 10);
  const rough =
    schedule.frequency === "monthly"
      ? (new Date(`${date}T12:00:00`).getFullYear() - new Date(`${origin}T12:00:00`).getFullYear()) * 12 +
        (new Date(`${date}T12:00:00`).getMonth() - new Date(`${origin}T12:00:00`).getMonth())
      : Math.floor(daysBetween(origin, date) / (schedule.frequency === "fortnightly" ? 14 : 7));
  for (let index = rough - 2; index <= rough + 3; index++) {
    const period = payPeriodAt(schedule, index);
    if (period && date >= period.start && date <= period.end) return period;
  }
  return null;
}

/** Next occurrence of payDay on or after a calendar date. Unknown weekdays return the date unchanged. */
export function payDateOnOrAfter(iso: string, payDay: string): string {
  const target = WEEKDAYS.indexOf(payDay.trim().toLowerCase());
  const day = iso.slice(0, 10);
  if (target < 0) return day;
  const d = new Date(`${day}T12:00:00`);
  const delta = (target - d.getDay() + 7) % 7;
  d.setDate(d.getDate() + delta);
  return d.toISOString().slice(0, 10);
}

/**
 * Period covered by a payment date.
 * Weekly and fortnightly match the existing Pay Frequencies preview:
 * the period ends four days before payday and runs 7 or 14 days.
 * Monthly is the calendar month before the payment month.
 */
export function periodFromPayment(frequency: PaySchedule["frequency"], payment: string): { start: string; end: string } {
  const pay = payment.slice(0, 10);
  if (frequency === "monthly") {
    const d = new Date(`${pay}T12:00:00`);
    d.setDate(1);
    d.setMonth(d.getMonth() - 1);
    const start = d.toISOString().slice(0, 10);
    const endD = new Date(`${pay}T12:00:00`);
    endD.setDate(0);
    return { start, end: endD.toISOString().slice(0, 10) };
  }
  const length = frequency === "fortnightly" ? 14 : 7;
  const end = addCalendarDays(pay, -4);
  return { start: addCalendarDays(end, -(length - 1)), end };
}

/** Upcoming period from the last finalised payday, or the next payday from `today`. */
export function calendarPayPeriod(schedule: PaySchedule, runs: PayRun[], today?: string): PayPeriodDates | null {
  const todayIso = (today ?? new Date().toISOString()).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayIso)) return null;
  if (schedule.periodAnchor && schedule.paymentAnchor) return nextAnchoredPeriod(schedule, todayIso);
  const fromRuns = nextPaymentDate(schedule, runs);
  const payDate = /^\d{4}-\d{2}-\d{2}/.test(fromRuns) ? fromRuns.slice(0, 10) : payDateOnOrAfter(todayIso, schedule.payDay);
  const { start, end } = periodFromPayment(schedule.frequency, payDate);
  return { start, end, payDate };
}

function shiftPeriod(period: PayPeriodDates, days: number): PayPeriodDates {
  return {
    start: addCalendarDays(period.start, days),
    end: addCalendarDays(period.end, days),
    payDate: addCalendarDays(period.payDate, days),
  };
}

/** The schedule period that contains `workDate`, aligned to `anchor`. */
export function periodContaining(schedule: PaySchedule, anchor: PayPeriodDates, workDate: string): PayPeriodDates {
  if (schedule.periodAnchor && schedule.paymentAnchor) {
    return anchoredPeriodContaining(schedule, workDate) ?? anchor;
  }
  const date = workDate.slice(0, 10);
  if (schedule.frequency === "monthly") {
    const startD = new Date(`${date}T12:00:00`);
    startD.setDate(1);
    const start = startD.toISOString().slice(0, 10);
    const endD = new Date(startD);
    endD.setMonth(endD.getMonth() + 1);
    endD.setDate(0);
    const end = endD.toISOString().slice(0, 10);
    return { start, end, payDate: payDateOnOrAfter(addCalendarDays(end, 1), schedule.payDay) };
  }
  const step = schedule.frequency === "fortnightly" ? 14 : 7;
  let period = anchor;
  for (let i = 0; i < 104 && date < period.start; i++) period = shiftPeriod(period, -step);
  for (let i = 0; i < 104 && date > period.end; i++) period = shiftPeriod(period, step);
  return period;
}

export function timesheetWorkDate(t: Pick<Timesheet, "startsAt" | "timezone">, fallbackTz: string): string {
  return zonedParts(t.startsAt, t.timezone || fallbackTz).date;
}

export function inPayPeriod(
  t: Pick<Timesheet, "startsAt" | "timezone">,
  period: PayPeriodDates,
  fallbackTz: string,
): boolean {
  const date = timesheetWorkDate(t, fallbackTz);
  return date >= period.start && date <= period.end;
}

/** Monday–Sunday week containing a work date, paid the Friday on or after that Sunday. */
export function mondayWeekContaining(workDate: string): PayPeriodDates {
  const day = workDate.slice(0, 10);
  const date = new Date(`${day}T12:00:00`);
  const mondayOffset = date.getDay() === 0 ? -6 : 1 - date.getDay();
  const start = addCalendarDays(day, mondayOffset);
  const end = addCalendarDays(start, 6);
  return { start, end, payDate: payDateOnOrAfter(end, "Friday") };
}

function earliestReadyWorkDate(
  timesheets: Pick<Timesheet, "startsAt" | "timezone" | "status" | "consumedByPayRunId" | "reservedByPayRunId">[],
  fallbackTz: string,
): string | undefined {
  return timesheets
    .filter((t) => t.status === "approved" && !t.consumedByPayRunId && !t.reservedByPayRunId)
    .map((t) => timesheetWorkDate(t, fallbackTz))
    .sort()[0];
}

/**
 * Oldest unpaid period that still has approved hours, otherwise the upcoming period.
 * One period at a time. With no saved pay frequency, that period is the Monday–Sunday week.
 */
export function suggestedPayPeriod(
  schedule: PaySchedule | undefined,
  runs: PayRun[],
  timesheets: Pick<Timesheet, "startsAt" | "timezone" | "status" | "consumedByPayRunId" | "reservedByPayRunId">[],
  fallbackTz: string,
  today?: string,
): PayPeriodDates | null {
  const earliest = earliestReadyWorkDate(timesheets, fallbackTz);
  if (!schedule) {
    const todayIso = (today ?? new Date().toISOString()).slice(0, 10);
    return mondayWeekContaining(earliest ?? todayIso);
  }
  const anchor = calendarPayPeriod(schedule, runs, today);
  if (!anchor) return null;
  if (!earliest) return anchor;
  return periodContaining(schedule, anchor, earliest);
}

export function addPayRunHref(period: PayPeriodDates, scheduleId?: string): string {
  const q = new URLSearchParams({
    periodStart: period.start,
    periodEnd: period.end,
    payDate: period.payDate,
  });
  if (scheduleId) q.set("payScheduleId", scheduleId);
  q.set("new", "regular");
  return `/employer/payroll/pay-runs?${q.toString()}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Calendar label with a leading day, matching "08 Nov 2026". */
export function payPeriodDateLabel(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-");
  return `${day} ${MONTHS[Number(month) - 1] ?? ""} ${year}`;
}

export function periodEndingLabel(frequency: PaySchedule["frequency"], end: string): string {
  const word = frequency === "monthly" ? "Month ending" : frequency === "fortnightly" ? "Fortnight ending" : "Week ending";
  return `${word} ${payPeriodDateLabel(end)}`;
}

export type FinancialYearOption = { id: string; label: string; start: string; end: string };

/** Australian financial years around `today`: the current year, plus one either side. */
export function financialYearsAround(today: string): FinancialYearOption[] {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const current = month >= 7 ? year : year - 1;
  return [current - 1, current, current + 1].map((startYear) => ({
    id: String(startYear),
    label: `${startYear}/${String(startYear + 1).slice(2)}`,
    start: `${startYear}-07-01`,
    end: `${startYear + 1}-06-30`,
  }));
}

export function financialYearId(iso: string): string {
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  return String(month >= 7 ? year : year - 1);
}

export const DEFAULT_WEEKLY_FREQUENCY_ID = "default-weekly";

export type PickerPeriod = {
  id: string;
  scheduleId?: string;
  start: string;
  end: string;
  payDate: string;
  label: string;
  yearId: string;
};

export type PayRunPicker = {
  regular: PickerPeriod[];
  frequencies: { id: string; label: string }[];
  years: FinancialYearOption[];
  periods: PickerPeriod[];
  usingDefaultWeekly: boolean;
};

function frequencyTitle(schedule: PaySchedule): string {
  const freq = schedule.frequency === "fortnightly" ? "Fortnightly" : schedule.frequency === "monthly" ? "Monthly" : "Weekly";
  return schedule.label.toLowerCase().startsWith(freq.toLowerCase()) ? schedule.label : `${freq} ${schedule.label}`;
}

function walkPeriods(anchor: PayPeriodDates, schedule: Pick<PaySchedule, "frequency">, from: string, to: string): PayPeriodDates[] {
  const out: PayPeriodDates[] = [];
  let period = anchor;
  if (schedule.frequency === "monthly") {
    for (let i = 0; i < 36 && period.end > from; i++) {
      const start = addMonthsClamped(period.start, -1);
      const end = addCalendarDays(addMonthsClamped(start, 1), -1);
      period = { start, end, payDate: addCalendarDays(end, daysBetween(period.end, period.payDate)) };
    }
    for (let i = 0; i < 40 && period.start <= to; i++) {
      if (period.end >= from && period.end <= to) out.push(period);
      const start = addMonthsClamped(period.start, 1);
      const end = addCalendarDays(addMonthsClamped(start, 1), -1);
      const lag = daysBetween(period.end, period.payDate);
      period = { start, end, payDate: addCalendarDays(end, lag) };
    }
    return out;
  }
  const step = schedule.frequency === "fortnightly" ? 14 : 7;
  for (let i = 0; i < 80 && period.end > from; i++) period = shiftPeriod(period, -step);
  for (let i = 0; i < 90 && period.start <= to; i++) {
    if (period.end >= from && period.end <= to) out.push(period);
    period = shiftPeriod(period, step);
  }
  return out;
}

function periodsCovering(schedule: PaySchedule | undefined, from: string, to: string, runs: PayRun[], today: string): PayPeriodDates[] {
  if (schedule?.periodAnchor && schedule.paymentAnchor) {
    const out: PayPeriodDates[] = [];
    for (let index = -8; index < 160; index++) {
      const period = payPeriodAt(schedule, index);
      if (!period) continue;
      if (period.start > to) break;
      if (period.end >= from && period.end <= to) out.push(period);
    }
    return out;
  }
  if (!schedule) {
    const out: PayPeriodDates[] = [];
    let cursor = mondayWeekContaining(from).start;
    for (let i = 0; i < 80; i++) {
      const period = mondayWeekContaining(cursor);
      if (period.start > to) break;
      if (period.end >= from && period.end <= to) out.push(period);
      cursor = addCalendarDays(cursor, 7);
    }
    return out;
  }
  const anchor = calendarPayPeriod(schedule, runs, today) ?? calendarPayPeriod(schedule, [], from);
  if (!anchor) return [];
  return walkPeriods(anchor, schedule, from, to);
}

function toPickerPeriod(frequencyId: string, scheduleId: string | undefined, frequency: PaySchedule["frequency"], period: PayPeriodDates, withCalendarName?: string): PickerPeriod {
  const ending = periodEndingLabel(frequency, period.end);
  return {
    id: `${frequencyId}:${period.end}`,
    scheduleId,
    start: period.start,
    end: period.end,
    payDate: period.payDate,
    label: withCalendarName ? `${withCalendarName} - ${ending}` : ending,
    yearId: financialYearId(period.end),
  };
}

/** Choices for the New pay run dialogs. Regular is the next period on each calendar. Unscheduled lists every period in the surrounding financial years. */
export function buildPayRunPicker(
  schedules: PaySchedule[],
  runs: PayRun[],
  timesheets: Parameters<typeof suggestedPayPeriod>[2],
  fallbackTz: string,
  today: string,
): PayRunPicker {
  const years = financialYearsAround(today);
  const from = years[0]!.start;
  const to = years[years.length - 1]!.end;
  const usingDefaultWeekly = schedules.length === 0;
  const frequencies = usingDefaultWeekly
    ? [{ id: DEFAULT_WEEKLY_FREQUENCY_ID, label: "Weekly" }]
    : schedules.map((schedule) => ({ id: schedule.id, label: frequencyTitle(schedule) }));

  const regular: PickerPeriod[] = usingDefaultWeekly
    ? (() => {
        const period = suggestedPayPeriod(undefined, runs, timesheets, fallbackTz, today);
        return period ? [toPickerPeriod(DEFAULT_WEEKLY_FREQUENCY_ID, undefined, "weekly", period, "Weekly")] : [];
      })()
    : schedules.flatMap((schedule) => {
        const period = suggestedPayPeriod(schedule, runs, timesheets, fallbackTz, today);
        return period ? [toPickerPeriod(schedule.id, schedule.id, schedule.frequency, period, frequencyTitle(schedule))] : [];
      });

  const periods = usingDefaultWeekly
    ? periodsCovering(undefined, from, to, runs, today).map((period) => toPickerPeriod(DEFAULT_WEEKLY_FREQUENCY_ID, undefined, "weekly", period))
    : schedules.flatMap((schedule) =>
        periodsCovering(schedule, from, to, runs, today).map((period) => toPickerPeriod(schedule.id, schedule.id, schedule.frequency, period)),
      );

  return { regular, frequencies, years, periods, usingDefaultWeekly };
}
