/**
 * Payroll export files and payloads for the main Australian payroll systems.
 *
 * - Employment Hero Payroll: CSV for Payroll → Timesheets → Import. Either
 *   real shift times (Employment Hero applies its award rules) or hours per
 *   pay category.
 * - MYOB Business / AccountRight: tab-separated timesheet import with "{}" in
 *   the first cell, as MYOB requires.
 * - Xero Payroll AU: has no timesheet file import, so timesheets are sent
 *   through the Xero API (see xeroTimesheetPayload; the server sends it).
 * - Any other system: a plain CSV with every shift.
 *
 * People without an ID for the chosen system are not written; the caller
 * lists them so nobody is silently left unpaid.
 */
import { auDate, hoursText, PAY_CATEGORIES, type EmployeePeriodHours, type PayCategory, type PayPeriod } from "./hours";

export type ExportProvider = "xero" | "employment_hero" | "myob" | "generic";

export const PROVIDER_LABEL: Record<ExportProvider, string> = {
  xero: "Xero Payroll",
  employment_hero: "Employment Hero Payroll",
  myob: "MYOB Business / AccountRight",
  generic: "Other payroll (CSV)",
};

/** What each pay category is called in the payroll system (pay category / payroll category / earnings rate). */
export type CategoryCodes = Partial<Record<PayCategory, string>>;

export interface ExportSettings {
  /** Employment Hero only: send shift times (EH applies award rules) or hours per category. */
  ehMode?: "shifts" | "categories";
  categoryCodes?: CategoryCodes;
}

export interface BuiltFile {
  fileName: string;
  mime: string;
  content: string;
  /** People left out, and why. */
  missing: { employeeId: string; fullName: string; reason: string }[];
  rowCount: number;
}

function csvCell(v: string | number): string {
  const s = String(v);
  // Neutralise spreadsheet formulas and quote when needed.
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
const csv = (rows: (string | number)[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
const tsvCell = (v: string | number) => String(v).replace(/[\t\r\n]+/g, " ");

/** "Jamie Lee" → { first: "Jamie", last: "Lee" }; single names go in last name. */
export function splitName(fullName: string): { first: string; last: string } {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 1) return { first: "", last: parts[0] ?? "" };
  return { first: parts.slice(0, -1).join(" "), last: parts[parts.length - 1]! };
}

function idFor(e: EmployeePeriodHours, provider: ExportProvider): string | undefined {
  const id = e.payrollIds?.[provider]?.trim();
  return id || undefined;
}

const fileStem = (provider: ExportProvider, p: PayPeriod) => `matchbase-${provider.replace("_", "-")}-timesheets-${p.start}-to-${p.end}`;

export function employmentHeroCsv(hours: EmployeePeriodHours[], period: PayPeriod, settings: ExportSettings = {}): BuiltFile {
  const missing: BuiltFile["missing"] = [];
  const mode = settings.ehMode ?? "shifts";
  const rows: (string | number)[][] = [];
  if (mode === "shifts") {
    rows.push(["Employee External ID", "Start Date and Time", "End Date and Time", "Break Start Date and Time", "Break End Date and Time", "Comments"]);
    for (const e of hours) {
      const id = idFor(e, "employment_hero");
      if (!id) {
        missing.push({ employeeId: e.employeeId, fullName: e.fullName, reason: "No Employment Hero external ID" });
        continue;
      }
      for (const s of e.shifts) {
        const endDate = s.endsAt > s.startsAt && s.endTime < s.startTime ? nextDay(s.date) : s.date;
        const b = s.breaks[0];
        rows.push([
          id,
          `${auDate(s.date)} ${s.startTime}`,
          `${auDate(endDate)} ${s.endTime}`,
          b ? `${auDate(b.start < s.startTime ? nextDay(s.date) : s.date)} ${b.start}` : "",
          b ? `${auDate(b.end < s.startTime ? nextDay(s.date) : s.date)} ${b.end}` : "",
          s.breaks.length > 1 ? `${s.unpaidBreakMinutes} min unpaid breaks in total` : "",
        ]);
      }
    }
  } else {
    rows.push(["Employee External ID", "Date", "Units", "Category Type", "Category External ID", "Comments"]);
    const codes = settings.categoryCodes ?? {};
    for (const e of hours) {
      const id = idFor(e, "employment_hero");
      if (!id) {
        missing.push({ employeeId: e.employeeId, fullName: e.fullName, reason: "No Employment Hero external ID" });
        continue;
      }
      for (const d of e.days) {
        const code = codes[d.category] || codes.ordinary || "";
        rows.push([id, auDate(d.date), hoursText(d.minutes), code ? "P" : "", code, d.category === "ordinary" ? "" : d.category.replace("_", " ")]);
      }
    }
  }
  return { fileName: `${fileStem("employment_hero", period)}.csv`, mime: "text/csv", content: csv(rows), missing, rowCount: rows.length - 1 };
}

export function myobTimesheetTxt(hours: EmployeePeriodHours[], period: PayPeriod, settings: ExportSettings = {}): BuiltFile {
  const missing: BuiltFile["missing"] = [];
  const codes = settings.categoryCodes ?? {};
  const ordinary = codes.ordinary || "Base Hourly";
  const lines: string[] = ["{}", ["Emp. Co./Last Name", "Emp. First Name", "Payroll Category", "Job", "Notes", "Date", "Units", "Emp. Card ID"].join("\t")];
  for (const e of hours) {
    const card = idFor(e, "myob");
    if (!card) {
      missing.push({ employeeId: e.employeeId, fullName: e.fullName, reason: "No MYOB card ID" });
      continue;
    }
    const { first, last } = splitName(e.fullName);
    for (const d of e.days) {
      lines.push([last, first, codes[d.category] || ordinary, "", `Matchbase ${d.category.replace("_", " ")}`, auDate(d.date), hoursText(d.minutes), card].map(tsvCell).join("\t"));
    }
  }
  return { fileName: `${fileStem("myob", period)}.txt`, mime: "text/plain", content: lines.join("\r\n") + "\r\n", missing, rowCount: lines.length - 2 };
}

export function genericCsv(hours: EmployeePeriodHours[], period: PayPeriod): BuiltFile {
  const rows: (string | number)[][] = [
    ["Employee", "Email", "Payroll ID", "Date", "Start", "End", "Unpaid break (min)", "Paid hours", "Weekday hours", "Saturday hours", "Sunday hours", "Public holiday hours"],
  ];
  for (const e of hours) {
    const pid = e.payrollIds?.generic ?? e.payrollIds?.xero ?? e.payrollIds?.employment_hero ?? e.payrollIds?.myob ?? "";
    for (const s of e.shifts) {
      rows.push([
        e.fullName,
        e.email,
        pid,
        auDate(s.date),
        s.startTime,
        s.endTime,
        s.unpaidBreakMinutes,
        hoursText(s.payableMinutes),
        ...PAY_CATEGORIES.map((c) => hoursText(s.categoryMinutes[c] ?? 0)),
      ]);
    }
  }
  return { fileName: `${fileStem("generic", period)}.csv`, mime: "text/csv", content: csv(rows), missing: [], rowCount: rows.length - 1 };
}

function nextDay(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Body for Xero Payroll AU 2.0 POST /Timesheets: one timesheet per person per
 * pay period, one line per date and pay category. Earnings rates come from the
 * person's ordinary rate unless the organisation mapped a rate for weekends or
 * public holidays. Dates outside the Xero calendar period are moved onto its
 * last day (an overnight shift at the very end of a period).
 */
export function xeroTimesheetPayload(args: {
  hours: EmployeePeriodHours;
  xeroEmployeeId: string;
  payrollCalendarId: string;
  period: PayPeriod;
  ordinaryEarningsRateId: string;
  earningsRateIds: CategoryCodes;
}): { payrollCalendarID: string; employeeID: string; startDate: string; endDate: string; timesheetLines: { date: string; earningsRateID: string; numberOfUnits: number }[] } {
  const merged = new Map<string, number>();
  for (const d of args.hours.days) {
    const date = d.date > args.period.end ? args.period.end : d.date < args.period.start ? args.period.start : d.date;
    const rate = args.earningsRateIds[d.category] || args.ordinaryEarningsRateId;
    const key = `${date}|${rate}`;
    merged.set(key, (merged.get(key) ?? 0) + d.minutes);
  }
  return {
    payrollCalendarID: args.payrollCalendarId,
    employeeID: args.xeroEmployeeId,
    startDate: args.period.start,
    endDate: args.period.end,
    timesheetLines: [...merged].map(([key, minutes]) => {
      const [date, earningsRateID] = key.split("|") as [string, string];
      return { date, earningsRateID, numberOfUnits: Math.round((minutes / 60) * 100) / 100 };
    }),
  };
}
