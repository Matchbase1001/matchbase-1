import { z } from "zod";
import type { EmploymentType } from "@/lib/domain/types";

/**
 * Employee CSV import: column mapping, row validation, duplicate detection
 * (email / user within org), and update-vs-create policy. Pure functions —
 * file parsing stays in the browser; the server re-validates mapped rows.
 * CSV fields never grant elevated permissions (teamAccess / admin ignored).
 */

export const EMPLOYEE_IMPORT_FIELDS = [
  { key: "fullName", label: "Full name", required: true, aliases: ["name", "full name", "employee", "employee name"] },
  { key: "email", label: "Email", required: true, aliases: ["email", "email address", "e-mail", "work email"] },
  { key: "roleTitle", label: "Role title", required: false, aliases: ["role", "role title", "job title", "title", "position"] },
  { key: "mobile", label: "Mobile", required: false, aliases: ["mobile", "phone", "mobile phone", "phone number", "mobile number", "contact number"] },
  { key: "employmentType", label: "Employment type", required: false, aliases: ["employment type", "type", "basis", "contract type"] },
  { key: "startDate", label: "Start date", required: false, aliases: ["start date", "start", "commencement", "commencement date"] },
  { key: "workplace", label: "Workplace", required: false, aliases: ["workplace", "location", "site", "store"] },
] as const;

export type EmployeeImportFieldKey = (typeof EMPLOYEE_IMPORT_FIELDS)[number]["key"];
export type EmployeeColumnMapping = Partial<Record<EmployeeImportFieldKey, string>>;

export const EMPLOYEE_CSV_TEMPLATE = `Full name,Email,Role title,Mobile,Employment type,Start date,Workplace
Alex Example,alex.example@example.com,Retail Team Member,0400 111 222,casual,2026-01-15,Main store
Jordan Blake,jordan.blake@example.com,Barista,,part_time,2026-02-01,Main store
`;

export const MAX_EMPLOYEE_IMPORT_ROWS = 2000;

const EMPLOYMENT_TYPE_ALIASES: Record<string, EmploymentType> = {
  full_time: "full_time",
  "full time": "full_time",
  fulltime: "full_time",
  ft: "full_time",
  part_time: "part_time",
  "part time": "part_time",
  parttime: "part_time",
  pt: "part_time",
  casual: "casual",
  contract: "contract",
  temporary: "temporary",
  temp: "temporary",
  internship: "internship",
  intern: "internship",
  other: "other",
};

const FIRST = ["first name", "firstname", "first", "given name", "given names", "preferred name"];
const LAST = ["last name", "lastname", "last", "surname", "family name"];
export const COMBINED_NAME_HEADER = "Full name (first + last)";

/**
 * Many payroll and HR exports have separate first and last name columns. When
 * there's no full-name column, adds one made from them so the file imports as is.
 */
export function withCombinedName(headers: string[], rows: Record<string, string>[]): { headers: string[]; rows: Record<string, string>[] } {
  const norm = (h: string) => h.trim().toLowerCase();
  const hasFull = headers.some((h) => (EMPLOYEE_IMPORT_FIELDS[0].aliases as readonly string[]).includes(norm(h)));
  const first = headers.find((h) => FIRST.includes(norm(h)));
  const last = headers.find((h) => LAST.includes(norm(h)));
  if (hasFull || (!first && !last)) return { headers, rows };
  return {
    headers: [COMBINED_NAME_HEADER, ...headers],
    rows: rows.map((r) => ({ [COMBINED_NAME_HEADER]: [first ? r[first] : "", last ? r[last] : ""].map((x) => (x ?? "").trim()).filter(Boolean).join(" "), ...r })),
  };
}

export function suggestEmployeeMapping(headers: string[]): EmployeeColumnMapping {
  const mapping: EmployeeColumnMapping = {};
  for (const field of EMPLOYEE_IMPORT_FIELDS) {
    const hit =
      field.key === "fullName" && headers.includes(COMBINED_NAME_HEADER)
        ? COMBINED_NAME_HEADER
        : headers.find((h) => (field.aliases as readonly string[]).includes(h.trim().toLowerCase()));
    if (hit) mapping[field.key] = hit;
  }
  return mapping;
}

export const employeeImportRowSchema = z.object({
  fullName: z.string().trim().min(1, "Name is required").max(120),
  email: z.email("Invalid email address").transform((e) => e.toLowerCase()),
  roleTitle: z.string().trim().max(120).optional(),
  mobile: z.string().trim().max(40).optional(),
  employmentType: z
    .enum(["full_time", "part_time", "casual", "contract", "temporary", "internship", "other"])
    .optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").optional(),
  workplace: z.string().trim().max(120).optional(),
});

export type EmployeeImportRow = z.infer<typeof employeeImportRowSchema>;

export type EmployeeImportDuplicateOf = "file" | "existing";

export interface EmployeeImportRowResult {
  row: number;
  ok: boolean;
  data?: EmployeeImportRow;
  errors: string[];
  /** Existing open employment matched by email or userId. */
  existingEmployeeId?: string;
  duplicateOf?: EmployeeImportDuplicateOf;
  /** When updateExisting is true and a match exists, preview marks update. */
  policy?: "create" | "update" | "skip_duplicate";
}

export interface ExistingEmployeeIndex {
  /** email → employee id for open employments in the org */
  byEmail: Map<string, string>;
  /** userId → employee id */
  byUserId: Map<string, string>;
  /** email → userId when a platform user exists with that email */
  emailToUserId: Map<string, string>;
}

function blankToUndefined(v: string | undefined): string | undefined {
  if (v === undefined) return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

function normaliseDate(s: string): string | undefined {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  const parsed = Date.parse(s);
  return Number.isNaN(parsed) ? s : new Date(parsed).toISOString().slice(0, 10);
}

function parseEmploymentType(raw: string | undefined): EmploymentType | undefined {
  if (!raw) return undefined;
  return EMPLOYMENT_TYPE_ALIASES[raw.trim().toLowerCase()];
}

export function mapEmployeeRow(raw: Record<string, string>, mapping: EmployeeColumnMapping): Record<string, unknown> {
  const get = (k: EmployeeImportFieldKey) => (mapping[k] ? blankToUndefined(raw[mapping[k]!]) : undefined);
  const start = get("startDate");
  const typeRaw = get("employmentType");
  return {
    fullName: get("fullName"),
    email: get("email"),
    roleTitle: get("roleTitle"),
    mobile: get("mobile"),
    employmentType: parseEmploymentType(typeRaw),
    startDate: start ? normaliseDate(start) : undefined,
    workplace: get("workplace"),
  };
}

export type EmployeeImportPolicy = {
  /** When true, rows matching an existing open employment update that card. */
  updateExisting: boolean;
};

/**
 * Validate mapped rows. Duplicates: same email twice in the file, or email/user
 * already on an open employment in the org. Elevated fields are never accepted.
 */
export function validateEmployeeRows(
  rows: Record<string, string>[],
  mapping: EmployeeColumnMapping,
  index: ExistingEmployeeIndex,
  policy: EmployeeImportPolicy = { updateExisting: false },
): EmployeeImportRowResult[] {
  const missingRequired = EMPLOYEE_IMPORT_FIELDS.filter((f) => f.required && !mapping[f.key]).map((f) => f.label);
  const seen = new Set<string>();
  return rows.map((raw, i) => {
    const row = i + 2;
    if (missingRequired.length) {
      return { row, ok: false, errors: [`Map required column(s): ${missingRequired.join(", ")}`] };
    }
    // Strip any permission-like columns that might have been mapped by mistake —
    // mapping only allows known fields, so teamAccess never enters the schema.
    const parsed = employeeImportRowSchema.safeParse(mapEmployeeRow(raw, mapping));
    if (!parsed.success) {
      return { row, ok: false, errors: parsed.error.issues.map((iss) => `${String(iss.path[0] ?? "row")}: ${iss.message}`) };
    }
    const email = parsed.data.email;
    if (seen.has(email)) {
      return {
        row,
        ok: false,
        data: parsed.data,
        errors: ["Duplicate email in file"],
        duplicateOf: "file",
        policy: "skip_duplicate",
      };
    }
    seen.add(email);

    const byEmailId = index.byEmail.get(email);
    const userId = index.emailToUserId.get(email);
    const byUserId = userId ? index.byUserId.get(userId) : undefined;
    const existingEmployeeId = byEmailId ?? byUserId;

    if (existingEmployeeId) {
      if (policy.updateExisting) {
        return {
          row,
          ok: true,
          data: parsed.data,
          errors: [],
          existingEmployeeId,
          duplicateOf: "existing",
          policy: "update",
        };
      }
      return {
        row,
        ok: false,
        data: parsed.data,
        errors: ["Already on your team with this email or user"],
        existingEmployeeId,
        duplicateOf: "existing",
        policy: "skip_duplicate",
      };
    }

    return { row, ok: true, data: parsed.data, errors: [], policy: "create" };
  });
}

/** True when every ok-or-updateable row is ready and no hard errors block all-or-nothing. */
export function employeeImportReadyForCommit(
  results: EmployeeImportRowResult[],
  mode: "all_or_nothing" | "per_row",
): { ready: boolean; reason?: string } {
  if (!results.length) return { ready: false, reason: "No rows to import." };
  if (mode === "all_or_nothing") {
    const bad = results.filter((r) => !r.ok);
    if (bad.length) return { ready: false, reason: `${bad.length} row(s) need fixing before an all-or-nothing import.` };
  }
  const actionable = results.filter((r) => r.ok);
  if (!actionable.length) return { ready: false, reason: "No rows ready to import." };
  return { ready: true };
}
