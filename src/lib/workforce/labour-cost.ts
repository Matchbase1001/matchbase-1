/**
 * Estimated wage cost of a roster before it is worked: each person's shift
 * is split by the workplace award (weekday, evening, Saturday, Sunday, public
 * holiday, overtime) the same way payroll splits approved hours, then priced
 * at the person's base hourly rate times the award's percentage for that kind
 * of hour, plus the superannuation guarantee.
 *
 * An estimate for planning only: the pay run in the payroll system is what
 * people are paid. People with no hourly rate are listed, not guessed.
 * Percentages are the adult penalty rates in the General Retail, Hospitality
 * and Restaurant awards; allowances and junior rates are not included.
 */
import type { Employee, ShiftBreak, Timesheet } from "@/lib/domain/workforce";
import { AWARD_HOUR_RULES, buildPeriodHours, PAY_CATEGORIES, type AwardHourRules, type EmployeePeriodHours, type PayCategory } from "@/lib/payroll/export/hours";
import { addDaysToDate } from "./intervals";

/** Superannuation guarantee rate from 1 July 2025. */
export const SUPER_GUARANTEE_PERCENT = 12;

type Table = Record<PayCategory, number>;
const t = (o: Partial<Table> & { ordinary: number }): Table => Object.fromEntries(PAY_CATEGORIES.map((c) => [c, o[c] ?? o.ordinary])) as Table;

export const PENALTY_PERCENT: Record<"retail" | "hospitality" | "restaurants" | "other", { permanent: Table; casual: Table }> = {
  retail: {
    permanent: t({ ordinary: 100, evening: 125, night: 125, saturday: 125, sunday: 150, public_holiday: 225, overtime: 150, overtime_extended: 200, public_holiday_overtime: 250 }),
    casual: t({ ordinary: 125, evening: 150, night: 150, saturday: 150, sunday: 175, public_holiday: 250, overtime: 175, overtime_extended: 225, public_holiday_overtime: 275 }),
  },
  hospitality: {
    permanent: t({ ordinary: 100, saturday: 125, sunday: 150, public_holiday: 225, overtime: 150, overtime_extended: 200, public_holiday_overtime: 250 }),
    casual: t({ ordinary: 125, saturday: 150, sunday: 175, public_holiday: 250, overtime: 175, overtime_extended: 225, public_holiday_overtime: 275 }),
  },
  restaurants: {
    permanent: t({ ordinary: 100, evening: 110, night: 115, saturday: 125, sunday: 150, public_holiday: 225, overtime: 150, overtime_extended: 200, public_holiday_overtime: 250 }),
    casual: t({ ordinary: 125, evening: 135, night: 140, saturday: 150, sunday: 175, public_holiday: 250, overtime: 175, overtime_extended: 225, public_holiday_overtime: 275 }),
  },
  other: {
    permanent: t({ ordinary: 100, overtime: 150, overtime_extended: 200, public_holiday_overtime: 200 }),
    casual: t({ ordinary: 125, overtime: 175, overtime_extended: 225, public_holiday_overtime: 225 }),
  },
};

export interface CostShift {
  shiftId: string;
  employeeId: string;
  startsAt: string;
  endsAt: string;
  breaks?: readonly ShiftBreak[];
}

export interface LabourCost {
  /** Wages before super, in cents. */
  wagesCents: number;
  superCents: number;
  totalCents: number;
  byShift: Record<string, number>;
  byDay: Record<string, number>;
  paidMinutes: number;
  /** People on the roster with no hourly rate, so their hours aren't costed. */
  missingRate: { employeeId: string; name: string }[];
}

const keyOf = (rules: AwardHourRules) =>
  rules.award === "MA000004" ? "retail" : rules.award === "MA000009" ? "hospitality" : rules.award === "MA000119" ? "restaurants" : "other";

export function estimateLabourCost(args: {
  shifts: readonly CostShift[];
  employees: readonly Employee[];
  /** Monday of the week (or first day); costing covers 7 days from it. */
  weekStart: string;
  timeZone: string;
  holidays: ReadonlySet<string>;
  rules: AwardHourRules;
}): LabourCost {
  const sheets: Timesheet[] = args.shifts.map(
    (s, i) =>
      ({
        id: `${s.shiftId}::${i}`,
        orgId: "",
        employeeId: s.employeeId,
        status: "approved",
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        breaks: [...(s.breaks ?? [])],
        timezone: args.timeZone,
        workplaceLabel: "",
        roleTitle: "",
        revision: 1,
        submittedBy: "",
      }) as Timesheet,
  );
  const hours = buildPeriodHours({
    period: { start: args.weekStart, end: addDaysToDate(args.weekStart, 6), timeZone: args.timeZone },
    employees: args.employees,
    timesheets: sheets,
    holidays: args.holidays,
    rulesFor: () => args.rules,
  });
  const table = PENALTY_PERCENT[keyOf(args.rules)];
  const byId = new Map(args.employees.map((e) => [e.id, e]));
  const out: LabourCost = { wagesCents: 0, superCents: 0, totalCents: 0, byShift: {}, byDay: {}, paidMinutes: 0, missingRate: [] };
  for (const h of hours) {
    const person = byId.get(h.employeeId);
    const rate = person?.hourlyRateCents;
    out.paidMinutes += h.totalMinutes;
    // Salaried: the week's salary, spread over their shifts by length. No penalty rates on top.
    if (person?.payArrangement === "salaried" && person.salaryCentsWeekly) {
      const total = h.shifts.reduce((t, s) => t + s.payableMinutes, 0) || 1;
      let left = person.salaryCentsWeekly;
      h.shifts.forEach((s, i) => {
        const cents = i === h.shifts.length - 1 ? left : Math.round((person.salaryCentsWeekly! * s.payableMinutes) / total);
        left -= cents;
        const shiftId = s.timesheetId.split("::")[0]!;
        out.byShift[shiftId] = (out.byShift[shiftId] ?? 0) + cents;
        out.byDay[s.date] = (out.byDay[s.date] ?? 0) + cents;
        out.wagesCents += cents;
      });
      continue;
    }
    if (!rate) {
      out.missingRate.push({ employeeId: h.employeeId, name: h.fullName });
      continue;
    }
    const pct = h.casual ? table.casual : table.permanent;
    for (const s of h.shifts) {
      let cents = 0;
      for (const [c, m] of Object.entries(s.categoryMinutes) as [PayCategory, number][]) cents += (rate * pct[c] * m) / 100 / 60;
      cents = Math.round(cents);
      const shiftId = s.timesheetId.split("::")[0]!;
      out.byShift[shiftId] = (out.byShift[shiftId] ?? 0) + cents;
      out.byDay[s.date] = (out.byDay[s.date] ?? 0) + cents;
      out.wagesCents += cents;
    }
  }
  out.superCents = Math.round((out.wagesCents * SUPER_GUARANTEE_PERCENT) / 100);
  out.totalCents = out.wagesCents + out.superCents;
  return out;
}

export function rulesKeyForIndustry(industry: string | undefined | null): "retail" | "hospitality" | "restaurants" | "other" {
  return industry === "retail" || industry === "hospitality" || industry === "restaurants" ? industry : "other";
}

export const rulesForIndustry = (industry: string | undefined | null) => AWARD_HOUR_RULES[rulesKeyForIndustry(industry)];

/** "$1,234" (whole dollars) for summaries. */
export const dollars = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-AU")}`;

export interface PayLine {
  category: PayCategory;
  minutes: number;
  /** Percent of the base rate, e.g. 125 for Saturday. */
  percent: number;
  /** Rate for this kind of hour, in cents (base × percent). */
  rateCents: number;
  amountCents: number;
}

export interface PersonPay {
  employeeId: string;
  fullName: string;
  casual: boolean;
  /** Base (ordinary, before casual loading) hourly rate; null when none is set. */
  baseRateCents: number | null;
  /** Annual salary in cents when the person is salaried (then pay is the salary for the period, not hours × rate). */
  annualSalaryCents: number | null;
  totalMinutes: number;
  lines: PayLine[];
  grossCents: number;
  superCents: number;
}

/**
 * Pay for approved hours: each kind of hour (weekday, evening, Saturday, Sunday,
 * public holiday, overtime) priced at the person's base rate times the award
 * percentage, casual loading included for casuals. Before tax; super on top.
 * People with no base rate are returned with no lines so the page can ask for one.
 */
export function payForHours(args: {
  hours: readonly EmployeePeriodHours[];
  employees: readonly Employee[];
  /** Award rules for the timesheet behind each shift (by its workplace). */
  rulesForTimesheet: (timesheetId: string) => AwardHourRules;
  /** Days in the pay period, for salaried pay (weekly salary × days ÷ 7). */
  periodDays?: number;
}): PersonPay[] {
  const byId = new Map(args.employees.map((e) => [e.id, e]));
  return args.hours.map((h) => {
    const person = byId.get(h.employeeId);
    const rate = person?.hourlyRateCents ?? null;
    const salaried = person?.payArrangement === "salaried" && person.salaryCentsWeekly ? person.salaryCentsWeekly : null;
    const out: PersonPay = {
      employeeId: h.employeeId,
      fullName: h.fullName,
      casual: h.casual,
      baseRateCents: rate,
      annualSalaryCents: salaried ? salaried * 52 : null,
      totalMinutes: h.totalMinutes,
      lines: [],
      grossCents: 0,
      superCents: 0,
    };
    if (salaried) {
      out.grossCents = Math.round((salaried * (args.periodDays ?? 7)) / 7);
      out.superCents = Math.round((out.grossCents * SUPER_GUARANTEE_PERCENT) / 100);
      return out;
    }
    if (!rate) return out;
    const lines = new Map<string, PayLine>();
    for (const s of h.shifts) {
      const table = PENALTY_PERCENT[keyOf(args.rulesForTimesheet(s.timesheetId))];
      const pct = h.casual ? table.casual : table.permanent;
      for (const [c, m] of Object.entries(s.categoryMinutes) as [PayCategory, number][]) {
        if (!m) continue;
        const key = `${c}|${pct[c]}`;
        const line = lines.get(key) ?? { category: c, minutes: 0, percent: pct[c], rateCents: Math.round((rate * pct[c]) / 100), amountCents: 0 };
        line.minutes += m;
        lines.set(key, line);
      }
    }
    out.lines = [...lines.values()]
      .map((l) => ({ ...l, amountCents: Math.round((rate * l.percent * l.minutes) / 100 / 60) }))
      .sort((a, b) => PAY_CATEGORIES.indexOf(a.category) - PAY_CATEGORIES.indexOf(b.category) || a.percent - b.percent);
    out.grossCents = out.lines.reduce((t, l) => t + l.amountCents, 0);
    out.superCents = Math.round((out.grossCents * SUPER_GUARANTEE_PERCENT) / 100);
    return out;
  });
}
