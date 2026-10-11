import { z } from "zod";

/**
 * CSV import: column mapping, row validation and duplicate detection.
 * Pure functions; parsing of the file itself happens in the browser (papaparse)
 * and the mapped rows are re-validated on the server.
 */

export const IMPORT_FIELDS = [
  { key: "fullName", label: "Full name", required: true, aliases: ["name", "full name", "candidate", "candidate name"] },
  { key: "email", label: "Email", required: true, aliases: ["email", "email address", "e-mail"] },
  { key: "phone", label: "Phone", required: false, aliases: ["phone", "mobile", "phone number"] },
  { key: "location", label: "Location", required: false, aliases: ["location", "city", "suburb"] },
  { key: "yearsExperience", label: "Years of experience", required: false, aliases: ["experience", "years", "years experience", "years of experience"] },
  { key: "skills", label: "Skills", required: false, aliases: ["skills", "key skills"] },
  { key: "availability", label: "Availability", required: false, aliases: ["availability", "available days"] },
  { key: "salaryExpectation", label: "Salary expectation", required: false, aliases: ["salary", "expected salary", "salary expectation", "pay expectation", "rate"] },
  { key: "appliedAt", label: "Application date", required: false, aliases: ["date", "applied", "application date", "applied at"] },
  { key: "source", label: "Source", required: false, aliases: ["source", "channel"] },
] as const;

export type ImportFieldKey = (typeof IMPORT_FIELDS)[number]["key"];
export type ColumnMapping = Partial<Record<ImportFieldKey, string>>;

export function suggestMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  for (const field of IMPORT_FIELDS) {
    const hit = headers.find((h) => (field.aliases as readonly string[]).includes(h.trim().toLowerCase()));
    if (hit) mapping[field.key] = hit;
  }
  return mapping;
}

const DAY_ALIASES: Record<string, string> = {
  mon: "mon",
  monday: "mon",
  tue: "tue",
  tues: "tue",
  tuesday: "tue",
  wed: "wed",
  wednesday: "wed",
  thu: "thu",
  thur: "thu",
  thurs: "thu",
  thursday: "thu",
  fri: "fri",
  friday: "fri",
  sat: "sat",
  saturday: "sat",
  sun: "sun",
  sunday: "sun",
};

export const importRowSchema = z.object({
  fullName: z.string().trim().min(1, "Name is required").max(120),
  email: z.email("Invalid email address").transform((e) => e.toLowerCase()),
  phone: z.string().trim().max(40).optional(),
  location: z.string().trim().max(120).optional(),
  yearsExperience: z.coerce.number().min(0).max(60).optional(),
  skills: z.array(z.string().trim().min(1).max(60)).max(50).default([]),
  availabilityDays: z.array(z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"])).default([]),
  salaryExpectation: z.coerce.number().min(0).max(10_000_000).optional(),
  appliedAt: z.iso.date().optional(),
  source: z.string().trim().max(40).optional(),
});

export type ImportRow = z.infer<typeof importRowSchema>;

export interface RowResult {
  row: number;
  ok: boolean;
  data?: ImportRow;
  errors: string[];
  duplicateOf?: "file" | "existing";
}

function blankToUndefined(v: string | undefined): string | undefined {
  if (v === undefined) return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

export function mapRow(raw: Record<string, string>, mapping: ColumnMapping): Record<string, unknown> {
  const get = (k: ImportFieldKey) => (mapping[k] ? blankToUndefined(raw[mapping[k]!]) : undefined);
  const skills = get("skills");
  const availability = get("availability");
  const salary = get("salaryExpectation");
  const applied = get("appliedAt");
  const years = get("yearsExperience");
  return {
    fullName: get("fullName"),
    email: get("email"),
    phone: get("phone"),
    location: get("location"),
    yearsExperience: years ? years.replace(/[^0-9.]/g, "") : undefined,
    skills: skills
      ? skills
          .split(/[;,|]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [],
    availabilityDays: availability
      ? Array.from(
          new Set(
            availability
              .toLowerCase()
              .split(/[^a-z]+/)
              .map((d) => DAY_ALIASES[d])
              .filter(Boolean),
          ),
        )
      : [],
    salaryExpectation: salary ? salary.replace(/[^0-9.]/g, "") : undefined,
    appliedAt: applied ? normaliseDate(applied) : undefined,
    source: get("source"),
  };
}

function normaliseDate(s: string): string | undefined {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s); // DD/MM/YYYY
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const parsed = Date.parse(s);
  return Number.isNaN(parsed) ? s : new Date(parsed).toISOString().slice(0, 10);
}

export function validateRows(rows: Record<string, string>[], mapping: ColumnMapping, existingEmails: Set<string>): RowResult[] {
  const missingRequired = IMPORT_FIELDS.filter((f) => f.required && !mapping[f.key]).map((f) => f.label);
  const seen = new Set<string>();
  return rows.map((raw, i) => {
    const row = i + 2; // header is row 1
    if (missingRequired.length) {
      return { row, ok: false, errors: [`Map required column(s): ${missingRequired.join(", ")}`] };
    }
    const parsed = importRowSchema.safeParse(mapRow(raw, mapping));
    if (!parsed.success) {
      return { row, ok: false, errors: parsed.error.issues.map((iss) => `${String(iss.path[0] ?? "row")}: ${iss.message}`) };
    }
    const email = parsed.data.email;
    if (existingEmails.has(email)) return { row, ok: false, data: parsed.data, errors: ["Already applied to this job"], duplicateOf: "existing" };
    if (seen.has(email)) return { row, ok: false, data: parsed.data, errors: ["Duplicate email in file"], duplicateOf: "file" };
    seen.add(email);
    return { row, ok: true, data: parsed.data, errors: [] };
  });
}

export const MAX_IMPORT_ROWS = 5000;
