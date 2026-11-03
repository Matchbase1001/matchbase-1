import type { PayrollOrgSettings } from "@/lib/domain/types";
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

/** Default organisation payroll settings when none are saved yet. */
export function defaultPayrollOrgSettings(): PayrollOrgSettings {
  return {
    bankAccount: GL_ACCOUNT_OPTIONS.bank[0]!,
    payg: GL_ACCOUNT_OPTIONS.payg[0]!,
    wagesExpense: GL_ACCOUNT_OPTIONS.wagesExpense[0]!,
    wagesPayable: GL_ACCOUNT_OPTIONS.wagesPayable[0]!,
    superLiability: GL_ACCOUNT_OPTIONS.superLiability[0]!,
    superExpense: GL_ACCOUNT_OPTIONS.superExpense[0]!,
    employeeGroups: "None",
    timesheetCategories: "None",
    showAnnualSalary: true,
    showEmploymentBasis: false,
    helpBannerHidden: false,
    setupBannerHidden: false,
    history: [],
  };
}

export type PayrollOrgSettingsPatch = Partial<
  Omit<PayrollOrgSettings, "history" | "updatedAt">
>;

const ACCOUNT_KEYS = [
  "bankAccount",
  "payg",
  "wagesExpense",
  "wagesPayable",
  "superLiability",
  "superExpense",
] as const;

const ACCOUNT_OPTION_LISTS: Record<(typeof ACCOUNT_KEYS)[number], readonly string[]> = {
  bankAccount: GL_ACCOUNT_OPTIONS.bank,
  payg: GL_ACCOUNT_OPTIONS.payg,
  wagesExpense: GL_ACCOUNT_OPTIONS.wagesExpense,
  wagesPayable: GL_ACCOUNT_OPTIONS.wagesPayable,
  superLiability: GL_ACCOUNT_OPTIONS.superLiability,
  superExpense: GL_ACCOUNT_OPTIONS.superExpense,
};

/** Resolves saved settings with defaults (missing keys filled). */
export function resolvePayrollOrgSettings(saved: PayrollOrgSettings | undefined | null): PayrollOrgSettings {
  const base = defaultPayrollOrgSettings();
  if (!saved) return base;
  return {
    ...base,
    ...saved,
    history: Array.isArray(saved.history) ? saved.history : [],
  };
}

export type PayrollOrgSettingsValidation =
  | { ok: true; value: PayrollOrgSettingsPatch }
  | { ok: false; error: string };

/** Validates a patch against known GL / tracking options. */
export function validatePayrollOrgSettingsPatch(input: PayrollOrgSettingsPatch): PayrollOrgSettingsValidation {
  const value: PayrollOrgSettingsPatch = {};

  for (const key of ACCOUNT_KEYS) {
    const raw = input[key];
    if (raw === undefined) continue;
    if (typeof raw !== "string" || !ACCOUNT_OPTION_LISTS[key].includes(raw)) {
      return { ok: false, error: `Invalid value for ${key}.` };
    }
    value[key] = raw;
  }

  if (input.employeeGroups !== undefined) {
    if (input.employeeGroups !== "None") return { ok: false, error: "Invalid employee groups option." };
    value.employeeGroups = input.employeeGroups;
  }
  if (input.timesheetCategories !== undefined) {
    if (input.timesheetCategories !== "None") return { ok: false, error: "Invalid timesheet categories option." };
    value.timesheetCategories = input.timesheetCategories;
  }
  if (input.showAnnualSalary !== undefined) {
    if (typeof input.showAnnualSalary !== "boolean") return { ok: false, error: "Show annual salary must be true or false." };
    value.showAnnualSalary = input.showAnnualSalary;
  }
  if (input.showEmploymentBasis !== undefined) {
    if (typeof input.showEmploymentBasis !== "boolean") return { ok: false, error: "Show employment basis must be true or false." };
    value.showEmploymentBasis = input.showEmploymentBasis;
  }
  if (input.helpBannerHidden !== undefined) {
    if (typeof input.helpBannerHidden !== "boolean") return { ok: false, error: "Help banner state is invalid." };
    value.helpBannerHidden = input.helpBannerHidden;
  }
  if (input.setupBannerHidden !== undefined) {
    if (typeof input.setupBannerHidden !== "boolean") return { ok: false, error: "Setup banner state is invalid." };
    value.setupBannerHidden = input.setupBannerHidden;
  }

  if (!Object.keys(value).length) return { ok: false, error: "No payroll settings changes to save." };
  return { ok: true, value };
}

function describePatch(patch: PayrollOrgSettingsPatch): string {
  const keys = Object.keys(patch);
  if (!keys.length) return "no changes";
  return keys.join(", ");
}

/**
 * Pure merge used by the server action and unit tests.
 * Returns the next settings object; does not mutate `current`.
 */
export function applyPayrollOrgSettings(args: {
  current: PayrollOrgSettings | undefined | null;
  patch: PayrollOrgSettingsPatch;
  at: string;
  byUserId: string;
  byName: string;
}): { settings: PayrollOrgSettings; changedKeys: string[] } {
  const validated = validatePayrollOrgSettingsPatch(args.patch);
  if (!validated.ok) throw new Error(validated.error);

  const previous = resolvePayrollOrgSettings(args.current);
  const changedKeys = (Object.keys(validated.value) as (keyof PayrollOrgSettingsPatch)[]).filter(
    (k) => previous[k] !== validated.value[k],
  );
  if (!changedKeys.length) {
    return { settings: previous, changedKeys: [] };
  }

  const next: PayrollOrgSettings = {
    ...previous,
    ...validated.value,
    updatedAt: args.at,
    history: [
      {
        at: args.at,
        byUserId: args.byUserId,
        byName: args.byName,
        detail: describePatch(
          Object.fromEntries(changedKeys.map((k) => [k, validated.value[k]])) as PayrollOrgSettingsPatch,
        ),
      },
      ...previous.history,
    ].slice(0, 40),
  };
  return { settings: next, changedKeys };
}
