import type { PayRun, PaySchedule, PayrollProfile } from "@/lib/domain/workforce";
import { EARNINGS_RATES } from "@/lib/payroll/timesheet-week";
import { nextPaymentDate } from "@/lib/payroll/display";

export type SettingsTab =
  | "organisation"
  | "pay-frequencies"
  | "holidays"
  | "pay-items"
  | "superannuation"
  | "automatic-superannuation";

export const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: "organisation", label: "Organisation" },
  { id: "pay-frequencies", label: "Pay Frequencies" },
  { id: "holidays", label: "Holidays" },
  { id: "pay-items", label: "Pay Items" },
  { id: "superannuation", label: "Superannuation" },
  { id: "automatic-superannuation", label: "Automatic Superannuation" },
];

export function parseSettingsTab(raw: string | undefined): SettingsTab {
  const hit = SETTINGS_TABS.find((t) => t.id === raw);
  return hit?.id ?? "organisation";
}

/** Demo GL account mappings (display-only). */
export const GL_ACCOUNT_OPTIONS = {
  bank: ["DUK Daily", "Business Transaction Account", "Payroll Clearing"],
  payg: ["825 - PAYG Withholdings Payable", "820 - GST Payable"],
  wagesExpense: ["477 - Wages and Salaries", "476 - Contractors"],
  wagesPayable: ["804 - Wages Payable - Payroll", "800 - Accounts Payable"],
  superLiability: ["826 - Superannuation Payable"],
  superExpense: ["478 - Superannuation"],
} as const;

export type DemoSuperFund = {
  name: string;
  type: "Regulated" | "Self Managed";
  usi: string;
  locked?: boolean;
};

export const DEMO_SUPER_FUNDS: DemoSuperFund[] = [
  { name: "HOSTPLUS Superannuation Fund - Basic", type: "Regulated", usi: "68007458820002", locked: true },
  { name: "AustralianSuper", type: "Regulated", usi: "65714394898001", locked: true },
  { name: "Australian Ethical Retail Superannuation Fund", type: "Regulated", usi: "49633461746020", locked: true },
  { name: "Mercer Business Super", type: "Regulated", usi: "33319303379001", locked: true },
  { name: "Rest Super", type: "Regulated", usi: "52653003840001", locked: true },
];

export function superFundsFromProfiles(profiles: PayrollProfile[]): DemoSuperFund[] {
  const fromProfiles = profiles
    .map((p) => p.superFundLabel?.trim())
    .filter((n): n is string => !!n)
    .filter((n, i, arr) => arr.indexOf(n) === i)
    .map((name) => {
      const known = DEMO_SUPER_FUNDS.find((f) => f.name.toLowerCase() === name.toLowerCase());
      return known ?? ({ name, type: "Regulated" as const, usi: "—", locked: true });
    });
  if (fromProfiles.length) {
    const names = new Set(fromProfiles.map((f) => f.name.toLowerCase()));
    return [...fromProfiles, ...DEMO_SUPER_FUNDS.filter((f) => !names.has(f.name.toLowerCase()))];
  }
  return DEMO_SUPER_FUNDS;
}

export type PayItemRow = {
  name: string;
  category: string;
  rate: string;
  account: string;
  reportableAsW1: boolean;
};

export function defaultEarningsPayItems(profiles: PayrollProfile[]): PayItemRow[] {
  const rateLabels = new Set<string>([...EARNINGS_RATES]);
  for (const p of profiles) {
    if (p.ordinaryEarningsRate) rateLabels.add(p.ordinaryEarningsRate);
  }
  const rows: PayItemRow[] = [...rateLabels].map((name) => {
    const overtime = /overtime/i.test(name);
    const bonus = /bonus|commission/i.test(name);
    return {
      name,
      category: overtime ? "Overtime Earnings" : bonus ? "Bonuses and Commissions" : "Ordinary Time Earnings",
      rate: "Rate per Unit",
      account: "477 - Wages and Salaries",
      reportableAsW1: !overtime || !/excl/i.test(name),
    };
  });
  rows.push({
    name: "Bonus",
    category: "Bonuses and Commissions",
    rate: "Rate per Unit",
    account: "477 - Wages and Salaries",
    reportableAsW1: true,
  });
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

function fmtAu(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Next pay period label + payment date for a schedule (Xero Pay Frequencies columns). */
export function schedulePeriodPreview(
  schedule: PaySchedule,
  runs: PayRun[],
): { payPeriod: string; nextPayPeriod: string; nextPaymentDate: string } {
  const freq =
    schedule.frequency === "fortnightly" ? "Fortnightly" : schedule.frequency === "monthly" ? "Monthly" : "Weekly";
  const payIso = nextPaymentDate(schedule, runs);
  if (!/^\d{4}-\d{2}-\d{2}/.test(payIso)) {
    return { payPeriod: freq, nextPayPeriod: "—", nextPaymentDate: payIso };
  }
  const payment = payIso.slice(0, 10);
  let start: string;
  let end: string;
  if (schedule.frequency === "monthly") {
    const d = new Date(`${payment}T12:00:00`);
    d.setDate(1);
    d.setMonth(d.getMonth() - 1);
    start = d.toISOString().slice(0, 10);
    const endD = new Date(`${payment}T12:00:00`);
    endD.setDate(0);
    end = endD.toISOString().slice(0, 10);
  } else if (schedule.frequency === "fortnightly") {
    end = addDays(payment, -4);
    start = addDays(end, -13);
  } else {
    // Weekly: period ends the Sunday before payment (matches Xero-style demo).
    end = addDays(payment, -4);
    start = addDays(end, -6);
  }
  return {
    payPeriod: freq,
    nextPayPeriod: `${fmtAu(start)} - ${fmtAu(end)}`,
    nextPaymentDate: fmtAu(payment),
  };
}

export const DEMO_PAYROLL_BANK = {
  bankLabel: "ANZ",
  accountName: "ANZ AU 012299 811456391",
  bsbAccount: "012-299 811456391",
};
