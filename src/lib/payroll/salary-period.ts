/**
 * Period salary amounts from an explicit weekly rate + pay schedule frequency.
 * Provisional / pending_review only until Fair Work sign-off — never invent awards.
 */

export type PayFrequency = "weekly" | "fortnightly" | "monthly";

export type SalaryPeriodInput = {
  weeklyCents: number;
  frequency: PayFrequency;
  /** Inclusive YYYY-MM-DD */
  periodStart: string;
  /** Inclusive YYYY-MM-DD */
  periodEnd: string;
  /** Employment commence YYYY-MM-DD */
  commenceDate?: string;
  /** Employment end YYYY-MM-DD (inclusive last day) */
  terminateDate?: string;
};

export type SalaryPeriodResult = {
  amountCents: number;
  calendarDaysInPeriod: number;
  payableDays: number;
  fullPeriodAmountCents: number;
  explanation: string;
};

function parseYmd(d: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) throw new Error(`Invalid date ${d}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function daysInclusive(start: string, end: string): number {
  const a = parseYmd(start);
  const b = parseYmd(end);
  if (b < a) return 0;
  return Math.floor((b - a) / 86_400_000) + 1;
}

function maxDate(a: string, b: string): string {
  return a >= b ? a : b;
}

function minDate(a: string, b: string): string {
  return a <= b ? a : b;
}

/** Expected calendar length for a supported full frequency period. */
export function expectedFullPeriodDays(frequency: PayFrequency, periodStart: string, periodEnd: string): number {
  const actual = daysInclusive(periodStart, periodEnd);
  if (frequency === "weekly") return 7;
  if (frequency === "fortnightly") return 14;
  // Monthly: use the actual calendar span of the named month period (caller must pass month bounds).
  return actual;
}

/**
 * Full-period gross from weekly rate for the schedule frequency.
 * weekly → 1× weekly; fortnightly → 2× weekly; monthly → round(weekly × 52/12).
 */
export function fullPeriodSalaryCents(weeklyCents: number, frequency: PayFrequency): number {
  if (!Number.isSafeInteger(weeklyCents) || weeklyCents <= 0) {
    throw new Error("Weekly salary must be a positive integer cent amount.");
  }
  if (frequency === "weekly") return weeklyCents;
  if (frequency === "fortnightly") return weeklyCents * 2;
  // monthly: 52/12 weeks per month
  return Math.round((weeklyCents * 52) / 12);
}

/**
 * Calculate salary for a selected pay period with commencement/termination proration
 * by calendar days within the period. Rejects ambiguous spans that do not match the
 * schedule frequency's supported full length (unless partial employment days apply).
 */
export function calculateSalaryForPeriod(input: SalaryPeriodInput): SalaryPeriodResult {
  const { weeklyCents, frequency, periodStart, periodEnd } = input;
  if (periodEnd < periodStart) {
    throw new Error("Pay period end must be on or after the start.");
  }

  const calendarDaysInPeriod = daysInclusive(periodStart, periodEnd);
  const expected = expectedFullPeriodDays(frequency, periodStart, periodEnd);

  if (frequency !== "monthly" && calendarDaysInPeriod !== expected) {
    throw new Error(
      `Period ${periodStart}–${periodEnd} is ${calendarDaysInPeriod} day(s); ${frequency} schedules require exactly ${expected} calendar days. Adjust the period or schedule.`,
    );
  }
  if (frequency === "monthly" && (calendarDaysInPeriod < 28 || calendarDaysInPeriod > 31)) {
    throw new Error(
      `Monthly period ${periodStart}–${periodEnd} spans ${calendarDaysInPeriod} days; expected a single calendar month (28–31 days).`,
    );
  }

  const fullPeriodAmountCents = fullPeriodSalaryCents(weeklyCents, frequency);

  let payableStart = periodStart;
  let payableEnd = periodEnd;
  if (input.commenceDate) payableStart = maxDate(periodStart, input.commenceDate);
  if (input.terminateDate) payableEnd = minDate(periodEnd, input.terminateDate);

  if (payableEnd < payableStart) {
    return {
      amountCents: 0,
      calendarDaysInPeriod,
      payableDays: 0,
      fullPeriodAmountCents,
      explanation: "Employee not employed during this period.",
    };
  }

  const payableDays = daysInclusive(payableStart, payableEnd);
  const amountCents =
    payableDays === calendarDaysInPeriod
      ? fullPeriodAmountCents
      : Math.round((fullPeriodAmountCents * payableDays) / calendarDaysInPeriod);

  const explanation =
    payableDays === calendarDaysInPeriod
      ? `Full ${frequency} period · ${payableDays} days · weekly ${weeklyCents}¢ → ${amountCents}¢`
      : `Partial ${frequency} period · ${payableDays}/${calendarDaysInPeriod} days · weekly ${weeklyCents}¢ → ${amountCents}¢`;

  return { amountCents, calendarDaysInPeriod, payableDays, fullPeriodAmountCents, explanation };
}
