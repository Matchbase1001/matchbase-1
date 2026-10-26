import type { Job, PayPeriod } from "@/lib/domain/types";
import type { JobDetailsInput } from "./schema";

export const INDUSTRIES = [
  "Retail",
  "Hospitality",
  "Healthcare",
  "Aged care",
  "Technology",
  "Logistics",
  "Administration",
  "Education",
  "Manufacturing",
  "Construction",
  "Professional services",
  "Other",
];

/** Candidate profile regions. Australia only for now; coordinates are city centres used for commute estimates. */
export const AUSTRALIAN_REGIONS = [
  { label: "Sydney, NSW", city: "Sydney", state: "NSW", lat: -33.8688, lng: 151.2093 },
  { label: "Melbourne, VIC", city: "Melbourne", state: "VIC", lat: -37.8136, lng: 144.9631 },
  { label: "Brisbane, QLD", city: "Brisbane", state: "QLD", lat: -27.4698, lng: 153.0251 },
  { label: "Perth, WA", city: "Perth", state: "WA", lat: -31.9505, lng: 115.8605 },
  { label: "Adelaide, SA", city: "Adelaide", state: "SA", lat: -34.9285, lng: 138.6007 },
  { label: "Gold Coast, QLD", city: "Gold Coast", state: "QLD", lat: -28.0167, lng: 153.4 },
  { label: "Newcastle, NSW", city: "Newcastle", state: "NSW", lat: -32.9283, lng: 151.7817 },
  { label: "Canberra, ACT", city: "Canberra", state: "ACT", lat: -35.2809, lng: 149.13 },
  { label: "Wollongong, NSW", city: "Wollongong", state: "NSW", lat: -34.4278, lng: 150.8931 },
  { label: "Hobart, TAS", city: "Hobart", state: "TAS", lat: -42.8821, lng: 147.3272 },
  { label: "Geelong, VIC", city: "Geelong", state: "VIC", lat: -38.1499, lng: 144.3617 },
  { label: "Townsville, QLD", city: "Townsville", state: "QLD", lat: -19.259, lng: 146.8169 },
  { label: "Cairns, QLD", city: "Cairns", state: "QLD", lat: -16.9186, lng: 145.7781 },
  { label: "Darwin, NT", city: "Darwin", state: "NT", lat: -12.4634, lng: 130.8456 },
  { label: "Launceston, TAS", city: "Launceston", state: "TAS", lat: -41.4332, lng: 147.1441 },
] as const;

/** A stored profile label is a postcode, or a city plus postcode. Older suburb labels return empty. */
export function postcodeFromLabel(label: string): string {
  const match = label.trim().match(/^(?:\D.*\s)?(\d{4})$/);
  return match?.[1] ?? "";
}

/** Australian preset cities so the demo works without a geocoding integration. */
export const LOCATION_PRESETS = AUSTRALIAN_REGIONS.map((r) => ({
  label: r.label,
  city: r.city,
  country: "Australia" as const,
  lat: r.lat,
  lng: r.lng,
  currency: "AUD" as const,
  state: r.state,
}));

/**
 * Build a job location label from free-text suburb/postcode input while typing.
 * Prefer selecting a suggestion so the stored label is "Suburb 2010" (searchable both ways).
 */
export function locationLabelFrom(cityLabel: string, suburbOrPostcode = ""): string {
  const detail = suburbOrPostcode.trim();
  if (!detail) return cityLabel;
  // Already "Suburb 2010"
  if (/^.+\s\d{4}$/.test(detail)) return detail;
  if (/^\d{4}$/.test(detail)) return `${cityLabel.split(",")[0]} ${detail}`;
  const state = cityLabel.includes(",") ? cityLabel.split(",")[1]?.trim() : undefined;
  return state ? `${detail}, ${state}` : `${detail}, ${cityLabel}`;
}

export function emptyJobDetails(currency = "AUD"): JobDetailsInput {
  const p = LOCATION_PRESETS.find((l) => l.currency === currency) ?? LOCATION_PRESETS[0];
  return {
    title: "",
    department: "",
    industry: "Retail",
    employmentTypes: ["part_time"],
    positions: 1,
    description: "",
    responsibilities: [],
    locationLabel: p.label,
    city: p.city,
    country: p.country,
    lat: p.lat,
    lng: p.lng,
    arrangement: "onsite",
    salaryMin: "",
    salaryMax: "",
    currency: p.currency,
    period: "hour",
    hoursMin: "",
    hoursMax: "",
    contractDuration: "",
    startDate: "",
    deadline: "",
    reference: "",
    includeStartDate: false,
    includeDeadline: false,
    includePay: false,
    includeHours: false,
  };
}

export function jobToDetails(job: Job): JobDetailsInput {
  return {
    title: job.title,
    department: job.department,
    industry: job.industry,
    employmentTypes: job.employmentTypes?.length ? [...job.employmentTypes] : ["part_time"],
    positions: job.positions,
    description: job.description,
    responsibilities: job.responsibilities,
    locationLabel: job.location.label,
    city: job.location.city,
    country: job.location.country,
    lat: job.location.lat,
    lng: job.location.lng,
    arrangement: job.arrangement,
    salaryMin: job.salary?.min ?? "",
    salaryMax: job.salary?.max ?? "",
    ...jobPayBasis(job),
    hoursMin: job.weeklyHours?.min ?? "",
    hoursMax: job.weeklyHours?.max ?? "",
    contractDuration: job.contractDuration ?? "",
    startDate: job.startDate?.slice(0, 10) ?? "",
    deadline: job.deadline?.slice(0, 10) ?? "",
    reference: job.reference ?? "",
    includeStartDate: !!job.startDate,
    includeDeadline: !!job.deadline,
    includePay: !!job.salary,
    includeHours: !!job.weeklyHours,
  };
}

function payAmount(v: unknown): number | undefined {
  if (v === "" || v === null || v === undefined) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Advertised pay from the job form. Both blank means pay isn't listed; a single
 * amount is treated as a fixed rate (min and max equal).
 */
export function salaryFromDetails(d: Pick<JobDetailsInput, "salaryMin" | "salaryMax" | "currency" | "period">): Job["salary"] {
  const min = payAmount(d.salaryMin);
  const max = payAmount(d.salaryMax);
  if (min === undefined && max === undefined) return undefined;
  return { min: min ?? max!, max: max ?? min!, currency: d.currency.toUpperCase(), period: d.period };
}

/** Currency and pay period for pay-related questions, even when the job doesn't list pay. */
export function jobPayBasis(job: Pick<Job, "salary" | "requirements" | "location">): { currency: string; period: PayPeriod } {
  if (job.salary) return { currency: job.salary.currency, period: job.salary.period };
  const spec = job.requirements.find((r) => r.spec.type === "salary_range")?.spec;
  if (spec?.type === "salary_range") return { currency: spec.currency, period: spec.period };
  const preset = LOCATION_PRESETS.find((p) => p.label === job.location.label) ?? LOCATION_PRESETS.find((p) => p.country === job.location.country);
  return { currency: preset?.currency ?? "AUD", period: "hour" };
}
