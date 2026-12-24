/**
 * Staff list import (CSV / spreadsheet export).
 *
 * Headers are matched loosely ("First name", "first_name", "Given name" …) so a
 * sheet exported from Xero, Employment Hero, MYOB or Excel works without
 * renaming. Email is the key: it links the record to the person's Matchbase
 * account when they sign in, and re-importing the same email updates the
 * existing record instead of adding a duplicate.
 */
import type { EmploymentType } from "@/lib/domain/types";

export type PayrollProviderId = "xero" | "employment_hero" | "myob" | "generic";

export interface StaffImportRow {
  line: number;
  fullName: string;
  email: string;
  /** Empty when the file has no role: new records get "Team member", existing ones keep theirs. */
  roleTitle: string;
  employmentType: EmploymentType;
  startDate?: string;
  locationLabel?: string;
  payrollIds: Partial<Record<PayrollProviderId, string>>;
  /** Weekly minimum hours, for the auto-roster. */
  minWeeklyHours?: number;
  /** Weekly maximum hours. */
  maxWeeklyHours?: number;
}

export interface StaffImportProblem {
  line: number;
  message: string;
}

export interface StaffImportParse {
  rows: StaffImportRow[];
  problems: StaffImportProblem[];
  /** Headers that were recognised, in file order, for the preview. */
  recognised: string[];
  ignored: string[];
}

const HEADER_ALIASES: Record<string, string[]> = {
  firstName: ["first name", "firstname", "given name", "given names", "first"],
  lastName: ["last name", "lastname", "surname", "family name", "last"],
  fullName: ["full name", "name", "employee name", "employee"],
  email: ["email", "email address", "e-mail", "work email", "personal email"],
  roleTitle: ["role", "job title", "position", "title", "role title"],
  employmentType: ["employment type", "employment basis", "type", "basis"],
  startDate: ["start date", "start", "commencement date", "hire date"],
  location: ["location", "workplace", "venue", "store", "site"],
  minHours: ["min hours", "minimum hours", "min hours per week", "minimum hours per week", "minimum weekly hours", "contracted hours", "min weekly hours"],
  maxHours: ["max hours", "maximum hours", "max hours per week", "maximum hours per week", "maximum weekly hours", "max weekly hours"],
  xero: ["xero employee id", "xero id", "xero employeeid"],
  employment_hero: ["employment hero id", "employment hero external id", "eh id", "eh external id", "external id", "keypay id"],
  myob: ["myob card id", "card id", "employee card id", "myob id"],
  generic: ["payroll id", "employee id", "employee number", "staff id", "staff number"],
};

const norm = (h: string) =>
  h
    .toLowerCase()
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function fieldFor(header: string): string | null {
  const h = norm(header);
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) if (aliases.some((a) => norm(a) === h || norm(a).replace(/ /g, "") === h.replace(/ /g, ""))) return field;
  return null;
}

/** RFC 4180 CSV (quotes, escaped quotes, CRLF, newlines in quotes). Tabs work too. */
export function parseDelimited(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const delim = (firstLine.match(/\t/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === "") quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function parseEmploymentType(raw: string): EmploymentType | null {
  const v = norm(raw);
  if (!v) return "casual";
  if (["casual", "cas", "c"].includes(v)) return "casual";
  if (["part time", "parttime", "pt", "p"].includes(v)) return "part_time";
  if (["full time", "fulltime", "ft", "f"].includes(v)) return "full_time";
  if (["contract", "contractor", "fixed term"].includes(v)) return "contract";
  if (["temporary", "temp"].includes(v)) return "temporary";
  return null;
}

/** Accepts 2027-02-04, 4/2/2027 and 04-02-2027 (Australian day-first). */
export function parseAuDate(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  let y: number, m: number, d: number;
  const iso = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const au = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (au) [d, m, y] = [Number(au[1]), Number(au[2]), Number(au[3].length === 2 ? `20${au[3]}` : au[3])];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

export const STAFF_IMPORT_MAX_ROWS = 2000;

export function parseStaffImport(text: string): StaffImportParse {
  const table = parseDelimited(text);
  const problems: StaffImportProblem[] = [];
  if (!table.length) return { rows: [], problems: [{ line: 1, message: "The file is empty." }], recognised: [], ignored: [] };
  const headers = table[0]!;
  const fields = headers.map(fieldFor);
  const recognised = headers.filter((_, i) => fields[i]);
  const ignored = headers.filter((h, i) => !fields[i] && h.trim());
  const col = (field: string) => fields.indexOf(field);
  if (col("email") < 0) return { rows: [], problems: [{ line: 1, message: 'No "Email" column. Email links each person to their Matchbase account.' }], recognised, ignored };
  if (col("fullName") < 0 && col("firstName") < 0 && col("lastName") < 0) {
    return { rows: [], problems: [{ line: 1, message: 'Add "First name" and "Last name" (or "Full name") columns.' }], recognised, ignored };
  }
  if (table.length - 1 > STAFF_IMPORT_MAX_ROWS) {
    return { rows: [], problems: [{ line: 1, message: `Import at most ${STAFF_IMPORT_MAX_ROWS} people at a time.` }], recognised, ignored };
  }

  const rows: StaffImportRow[] = [];
  const seen = new Map<string, number>();
  for (let r = 1; r < table.length; r++) {
    const line = r + 1;
    const cells = table[r]!;
    const get = (field: string) => {
      const i = col(field);
      return i >= 0 ? (cells[i] ?? "").trim() : "";
    };
    const email = get("email").toLowerCase();
    const name = get("fullName") || [get("firstName"), get("lastName")].filter(Boolean).join(" ");
    if (!email && !name) continue;
    if (!EMAIL.test(email)) {
      problems.push({ line, message: email ? `"${email}" is not a valid email.` : "Email is missing." });
      continue;
    }
    if (!name) {
      problems.push({ line, message: "Name is missing." });
      continue;
    }
    const dup = seen.get(email);
    if (dup) {
      problems.push({ line, message: `${email} is already on line ${dup}.` });
      continue;
    }
    const employmentType = parseEmploymentType(get("employmentType"));
    if (!employmentType) {
      problems.push({ line, message: `Employment type "${get("employmentType")}" isn't recognised. Use casual, part time or full time.` });
      continue;
    }
    const startRaw = get("startDate");
    const startDate = startRaw ? parseAuDate(startRaw) : null;
    if (startRaw && !startDate) {
      problems.push({ line, message: `Start date "${startRaw}" isn't a date. Use DD/MM/YYYY.` });
      continue;
    }
    const hours = (key: string, label: string) => {
      const raw = get(key);
      if (!raw) return { value: undefined as number | undefined };
      const n = Number(raw.replace(/h(ou)?rs?$/i, "").trim());
      if (!Number.isFinite(n) || n < 0 || n > 80) return { error: `${label} "${raw}" must be a number of hours from 0 to 80.` };
      return { value: n };
    };
    const minH = hours("minHours", "Minimum hours");
    const maxH = hours("maxHours", "Maximum hours");
    if ("error" in minH || "error" in maxH) {
      problems.push({ line, message: ("error" in minH ? minH.error : (maxH as { error: string }).error)! });
      continue;
    }
    if (minH.value != null && maxH.value != null && maxH.value < minH.value) {
      problems.push({ line, message: "Maximum hours can't be less than minimum hours." });
      continue;
    }
    const payrollIds: StaffImportRow["payrollIds"] = {};
    for (const p of ["xero", "employment_hero", "myob", "generic"] as const) {
      const v = get(p);
      if (v) payrollIds[p] = v;
    }
    seen.set(email, line);
    rows.push({
      line,
      fullName: name.replace(/\s+/g, " ").slice(0, 120),
      email,
      roleTitle: get("roleTitle").slice(0, 80),
      employmentType,
      startDate: startDate ?? undefined,
      locationLabel: get("location") || undefined,
      payrollIds,
      minWeeklyHours: minH.value,
      maxWeeklyHours: maxH.value,
    });
  }
  if (!rows.length && !problems.length) problems.push({ line: 2, message: "No people found under the header row." });
  return { rows, problems, recognised, ignored };
}

/** A starter file people can fill in. */
export const STAFF_IMPORT_TEMPLATE =
  "First name,Last name,Email,Role,Employment type,Start date,Location,Min hours,Max hours,Xero employee ID,Employment Hero external ID,MYOB card ID\r\n" +
  "Jamie,Lee,jamie.lee@example.com,Retail assistant,Casual,04/02/2027,Royal Exhibition Building,12,30,,,\r\n";
