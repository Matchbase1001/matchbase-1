import { z } from "zod";
import { checkCriterionText, isForbiddenAttribute } from "@/lib/fairness/guard";
import { STANDARD_ATTRIBUTES, WEEKDAYS, type Requirement } from "@/lib/domain/types";

const minutes = z.number().int().min(0).max(1440);
const slot = z.object({ day: z.enum(WEEKDAYS as [string, ...string[]]), start: minutes, end: minutes }).refine((s) => s.end > s.start, "Shift end must be after start");
const strList = z.array(z.string().trim().min(1).max(80)).max(40);

export const requirementSpecSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("yes_no"), expected: z.boolean() }),
  z.object({ type: z.literal("single_choice"), options: strList.min(1), accepted: strList.min(1) }),
  z.object({ type: z.literal("multi_choice"), options: strList.min(1), accepted: strList.min(1), minMatches: z.number().int().min(1).max(40) }),
  z.object({ type: z.literal("numeric"), min: z.number().min(0).max(1_000_000).optional(), max: z.number().min(0).max(1_000_000).optional(), unit: z.string().max(20).optional() }),
  z.object({ type: z.literal("date"), latest: z.iso.date().optional(), earliest: z.iso.date().optional() }),
  z.object({ type: z.literal("time_range"), slot }),
  z.object({ type: z.literal("weekly_availability"), slots: z.array(slot).min(1).max(28), minSlots: z.number().int().min(1).max(28) }),
  z.object({
    type: z.literal("location_radius"),
    center: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), label: z.string().max(120) }),
    radiusKm: z.number().min(1).max(500),
  }),
  z.object({ type: z.literal("text"), keywords: strList }),
  z.object({ type: z.literal("qualification"), names: strList.min(1), mustBeCurrent: z.boolean(), requireEvidence: z.boolean() }),
  z.object({ type: z.literal("document"), documentType: z.string().trim().min(1).max(80) }),
  z.object({ type: z.literal("salary_range"), min: z.number().min(0), max: z.number().min(0), currency: z.string().length(3), period: z.enum(["hour", "week", "month", "year"]) }),
]);

const attributeSchema = z
  .string()
  .refine((k) => k in STANDARD_ATTRIBUTES || /^custom:[a-z0-9_-]{2,40}$/.test(k), "Unknown attribute")
  .refine((k) => !isForbiddenAttribute(k), "This attribute cannot be used for matching");

export const requirementSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().trim().min(2, "Give the requirement a name").max(120),
  kind: z.enum(["essential", "preferred"]),
  weight: z.number().int().min(0).max(100),
  attribute: attributeSchema,
  spec: requirementSpecSchema,
  rationale: z.string().trim().max(300).optional(),
  prompt: z.string().trim().max(200).optional(),
  order: z.number().int().min(0),
});

export const requirementsSchema = z.array(requirementSchema).max(30, "Keep requirements to 30 or fewer");

export interface RequirementIssue {
  requirementId: string;
  message: string;
}

/** Validates shape and fairness. Returns issues instead of throwing so the UI can show them inline. */
export function validateRequirements(input: unknown): { ok: true; value: Requirement[] } | { ok: false; issues: RequirementIssue[] } {
  const parsed = requirementsSchema.safeParse(input);
  if (!parsed.success) {
    const reqs = Array.isArray(input) ? (input as { id?: string }[]) : [];
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => ({
        requirementId: typeof i.path[0] === "number" ? (reqs[i.path[0]]?.id ?? "") : "",
        message: `${i.path.slice(1).join(".") || "Requirement"}: ${i.message}`,
      })),
    };
  }
  const issues: RequirementIssue[] = [];
  for (const r of parsed.data) {
    const texts = [r.label, r.rationale ?? "", r.prompt ?? ""];
    if (r.spec.type === "text") texts.push(...r.spec.keywords);
    if (r.spec.type === "single_choice" || r.spec.type === "multi_choice") texts.push(...r.spec.options);
    for (const t of texts) for (const issue of checkCriterionText(t)) issues.push({ requirementId: r.id, message: issue.message });
    if (r.spec.type === "salary_range" && r.spec.max < r.spec.min) issues.push({ requirementId: r.id, message: "Maximum pay must be at least the minimum." });
    if (r.spec.type === "numeric" && r.spec.min !== undefined && r.spec.max !== undefined && r.spec.max < r.spec.min)
      issues.push({ requirementId: r.id, message: "Maximum must be at least the minimum." });
    if (r.spec.type === "weekly_availability" && r.spec.minSlots > r.spec.slots.length) issues.push({ requirementId: r.id, message: "Minimum shifts can't exceed the number of shifts listed." });
    if (r.kind === "preferred" && r.weight === 0) issues.push({ requirementId: r.id, message: "Preferred criteria need a weight above zero." });
  }
  if (!parsed.data.some((r) => r.kind === "essential") && !parsed.data.some((r) => r.kind === "preferred") && parsed.data.length) {
    issues.push({ requirementId: "", message: "Add at least one requirement." });
  }
  return issues.length ? { ok: false, issues: dedupe(issues) } : { ok: true, value: parsed.data as Requirement[] };
}

function dedupe(issues: RequirementIssue[]) {
  const seen = new Set<string>();
  return issues.filter((i) => {
    const k = `${i.requirementId}|${i.message}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Blank pay inputs arrive as "" and mean "not listed". */
const optionalPay = z.preprocess((v) => (v === "" || v === null ? undefined : v), z.coerce.number("Enter pay as a number").min(0, "Pay can't be negative").max(10_000_000).optional());
/** Blank hours inputs arrive as "" and mean "not listed". */
const optionalHours = z.preprocess((v) => (v === "" || v === null ? undefined : v), z.coerce.number("Enter hours as a number").min(0).max(80).optional());

const jobDetailsFields = z.object({
  title: z.string().trim().min(3, "Enter a job title").max(120),
  department: z.string().trim().max(80).default(""),
  industry: z.string().trim().min(2, "Choose an industry").max(80),
  employmentTypes: z.array(z.enum(["full_time", "part_time", "casual", "contract", "temporary", "internship", "other"])).min(1, "Select at least one employment type"),
  /** Always stored; no longer collected in the create UI (defaults to 1). */
  positions: z.coerce.number().int().min(1).max(500).default(1),
  description: z.string().trim().min(20, "Describe the role in at least 20 characters").max(8000),
  responsibilities: z.array(z.string().trim().min(1).max(300)).max(30).default([]),
  locationLabel: z.string().trim().min(2, "Enter a location").max(120),
  city: z.string().trim().max(80).default(""),
  country: z.string().trim().min(2, "Enter a country").max(80),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  arrangement: z.enum(["onsite", "hybrid", "remote"]),
  salaryMin: optionalPay,
  salaryMax: optionalPay,
  currency: z.string().length(3),
  period: z.enum(["hour", "week", "month", "year"]),
  hoursMin: optionalHours,
  hoursMax: optionalHours,
  contractDuration: z.string().trim().max(80).optional(),
  startDate: z.iso
    .date()
    .optional()
    .or(z.literal("").transform(() => undefined)),
  deadline: z.iso
    .date()
    .optional()
    .or(z.literal("").transform(() => undefined)),
  reference: z.string().trim().max(40).optional(),
  /** UI-only: when false, start date / deadline / pay / hours are omitted from the listing. Not stored on Job. */
  includeStartDate: z.boolean().optional(),
  includeDeadline: z.boolean().optional(),
  includePay: z.boolean().optional(),
  includeHours: z.boolean().optional(),
});

export const jobDetailsSchema = jobDetailsFields.superRefine((v, ctx) => {
  if (v.includePay) {
    if (v.salaryMin === undefined && v.salaryMax === undefined) {
      ctx.addIssue({ code: "custom", path: ["salaryMin"], message: "Enter the pay to advertise, or untick Include pay." });
    }
  }
  if (v.salaryMin !== undefined && v.salaryMax !== undefined && v.salaryMax < v.salaryMin) {
    ctx.addIssue({ code: "custom", path: ["salaryMax"], message: "Maximum pay must be at least the minimum." });
  }
  if (v.includeHours) {
    if (v.hoursMin === undefined || v.hoursMax === undefined) {
      ctx.addIssue({ code: "custom", path: ["hoursMin"], message: "Enter min and max hours per week, or untick Include hours." });
    } else if (v.hoursMax < v.hoursMin) {
      ctx.addIssue({ code: "custom", path: ["hoursMax"], message: "Maximum weekly hours must be at least the minimum." });
    }
  }
  if (v.includeStartDate && !v.startDate) {
    ctx.addIssue({ code: "custom", path: ["startDate"], message: "Choose a start date, or untick Include start date." });
  }
  if (v.includeDeadline && !v.deadline) {
    ctx.addIssue({ code: "custom", path: ["deadline"], message: "Choose an application deadline, or untick Include application deadline." });
  }
  if (!/\b\d{4}\b/.test(v.locationLabel)) {
    ctx.addIssue({ code: "custom", path: ["locationLabel"], message: "Enter a suburb or postcode, then pick a match from the list." });
  }
});

export type JobDetailsInput = z.input<typeof jobDetailsSchema>;

/** Stored as the title of a draft saved before it had one. */
export const UNTITLED_DRAFT = "Untitled draft";

/** Drafts can be saved half-finished: no title or description yet. Publishing still needs the full details. */
export const jobDraftSchema = jobDetailsFields
  .extend({
    title: z
      .string()
      .trim()
      .max(120)
      .transform((t) => t || UNTITLED_DRAFT),
    description: z.string().trim().max(8000),
    /** Drafts may not have employment types picked yet. */
    employmentTypes: z.array(z.enum(["full_time", "part_time", "casual", "contract", "temporary", "internship", "other"])).default([]),
  })
  .superRefine((v, ctx) => {
    if (v.salaryMin !== undefined && v.salaryMax !== undefined && v.salaryMax < v.salaryMin) {
      ctx.addIssue({ code: "custom", path: ["salaryMax"], message: "Maximum pay must be at least the minimum." });
    }
  });

/** What still has to be filled in before a draft can go live. Empty when it's ready. */
export function publishProblems(job: { title: string; description: string; location?: { label: string } }): string[] {
  const problems: string[] = [];
  if (job.title.trim().length < 3 || job.title === UNTITLED_DRAFT) problems.push("Enter a job title.");
  if (job.description.trim().length < 20) problems.push("Describe the role in at least 20 characters.");
  if (job.location && !/\b\d{4}\b/.test(job.location.label)) problems.push("Enter a suburb or postcode for the job location.");
  return problems;
}
