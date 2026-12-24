import type { AttributeKey, CriterionType, Requirement, RequirementSpec } from "@/lib/domain/types";
import { hm } from "@/lib/domain/time";

export interface JobContext {
  currency: string;
  period: "hour" | "week" | "month" | "year";
  country: string;
  location: { lat: number; lng: number; label: string };
  /** Advertised pay; both absent when the job doesn't list pay. */
  salaryMin?: number;
  salaryMax?: number;
}

export interface RequirementTemplate {
  key: string;
  label: string;
  description: string;
  type: CriterionType;
  /** Why the template can't be added for this job, if it can't. */
  unavailable?: (ctx: JobContext) => string | undefined;
  build: (ctx: JobContext) => Pick<Requirement, "label" | "attribute" | "spec" | "rationale"> & { kind?: Requirement["kind"] };
}

export const REQUIREMENT_TEMPLATES: RequirementTemplate[] = [
  {
    key: "work_rights",
    label: "Work authorisation",
    description: "Lawful right to work for this role",
    type: "yes_no",
    build: (c) => ({ kind: "essential", label: `Right to work in ${c.country}`, attribute: "work_rights", spec: { type: "yes_no", expected: true }, rationale: "Required by law for this role." }),
  },
  {
    key: "shift",
    label: "Specific shift",
    description: "e.g. Saturday 12–8 PM",
    type: "time_range",
    build: () => ({ label: "Available Saturdays 12 PM – 8 PM", attribute: "availability", spec: { type: "time_range", slot: { day: "sat", start: hm(12), end: hm(20) } } }),
  },
  {
    key: "weekly",
    label: "Weekly availability",
    description: "Cover a number of listed shifts",
    type: "weekly_availability",
    build: () => ({
      label: "Covers at least 3 rostered shifts",
      attribute: "availability",
      spec: {
        type: "weekly_availability",
        slots: [
          { day: "mon", start: hm(9), end: hm(17) },
          { day: "wed", start: hm(9), end: hm(17) },
          { day: "fri", start: hm(9), end: hm(17) },
          { day: "sat", start: hm(9), end: hm(17) },
        ],
        minSlots: 3,
      },
    }),
  },
  {
    key: "experience",
    label: "Experience",
    description: "Minimum years of relevant experience",
    type: "numeric",
    build: () => ({ label: "Relevant experience", attribute: "years_experience", spec: { type: "numeric", min: 1, unit: "years" } }),
  },
  {
    key: "skills",
    label: "Skills",
    description: "Match a set of skills, including related wording",
    type: "multi_choice",
    build: () => ({
      label: "Key skills",
      attribute: "skills",
      spec: { type: "multi_choice", options: ["Customer service", "Cash handling", "Stock control"], accepted: ["Customer service", "Cash handling", "Stock control"], minMatches: 2 },
    }),
  },
  {
    key: "qualification",
    label: "Qualification or licence",
    description: "Certificates, registrations, checks",
    type: "qualification",
    build: () => ({ label: "First Aid Certificate", attribute: "qualifications", spec: { type: "qualification", names: ["First Aid Certificate"], mustBeCurrent: true, requireEvidence: false } }),
  },
  {
    key: "salary",
    label: "Pay alignment",
    description: "Candidate expectation within range",
    type: "salary_range",
    unavailable: (c) => (c.salaryMin === undefined || c.salaryMax === undefined ? "Add pay in the job details to use this" : undefined),
    build: (c) => ({
      label: "Pay expectation within range",
      attribute: "salary_expectation",
      spec: { type: "salary_range", min: c.salaryMin ?? 0, max: c.salaryMax ?? 0, currency: c.currency, period: c.period },
    }),
  },
  {
    key: "location",
    label: "Commute distance",
    description: "Within a radius of the workplace",
    type: "location_radius",
    build: (c) => ({ label: "Lives within 15 km", attribute: "location", spec: { type: "location_radius", center: c.location, radiusKm: 15 } }),
  },
  {
    key: "start",
    label: "Start date",
    description: "Can start by a date",
    type: "date",
    build: () => ({ label: "Can start within 3 weeks", attribute: "start_date", spec: { type: "date", latest: new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10) } }),
  },
  {
    key: "licence",
    label: "Driver's licence",
    description: "Holds a current licence",
    type: "yes_no",
    build: () => ({ label: "Current driver's licence", attribute: "drivers_licence", spec: { type: "yes_no", expected: true } }),
  },
  {
    key: "document",
    label: "Document evidence",
    description: "e.g. police check",
    type: "document",
    build: () => ({ label: "Police check", attribute: "documents", spec: { type: "document", documentType: "Police check" } }),
  },
  {
    key: "industry",
    label: "Industry background",
    description: "Experience in an industry",
    type: "single_choice",
    build: () => ({
      label: "Retail or hospitality background",
      attribute: "industry_experience",
      spec: { type: "single_choice", options: ["Retail", "Hospitality", "Other"], accepted: ["Retail", "Hospitality"] },
    }),
  },
  {
    key: "language",
    label: "Language",
    description: "Speaks a language the job genuinely needs",
    type: "multi_choice",
    build: () => ({
      kind: "preferred",
      label: "Speaks Korean (conversational or better)",
      attribute: "languages",
      rationale: "Many customers speak this language. Only require a language the job genuinely needs.",
      spec: { type: "multi_choice", options: ["Korean (conversational)", "Korean (fluent)", "Korean (native)"], accepted: ["Korean (conversational)"], minMatches: 1 },
    }),
  },
  {
    key: "custom_yes_no",
    label: "Custom yes / no",
    description: "Any job-related yes/no question",
    type: "yes_no",
    build: () => ({ label: "Comfortable lifting up to 15 kg", attribute: `custom:q${Math.random().toString(36).slice(2, 8)}` as AttributeKey, spec: { type: "yes_no", expected: true } }),
  },
  {
    key: "custom_text",
    label: "Free-text answer",
    description: "Reviewed by a person",
    type: "text",
    build: () => ({ label: "Describe a time you resolved a customer issue", attribute: `custom:t${Math.random().toString(36).slice(2, 8)}` as AttributeKey, spec: { type: "text", keywords: [] } }),
  },
];

export function newRequirement(t: RequirementTemplate, ctx: JobContext, order: number): Requirement {
  const b = t.build(ctx);
  const kind = b.kind ?? "preferred";
  return {
    id: `req_${Math.random().toString(36).slice(2, 10)}`,
    label: b.label,
    kind,
    weight: kind === "essential" ? 0 : 20,
    attribute: b.attribute,
    spec: b.spec as RequirementSpec,
    rationale: b.rationale,
    order,
  };
}
