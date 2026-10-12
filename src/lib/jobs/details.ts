import type { Job } from "@/lib/domain/types";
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

/** Fictional preset locations so the demo works without a geocoding integration. */
export const LOCATION_PRESETS = [
  { label: "Sydney CBD, NSW", city: "Sydney", country: "Australia", lat: -33.8688, lng: 151.2093, currency: "AUD" },
  { label: "Melbourne CBD, VIC", city: "Melbourne", country: "Australia", lat: -37.8136, lng: 144.9631, currency: "AUD" },
  { label: "Brisbane CBD, QLD", city: "Brisbane", country: "Australia", lat: -27.4698, lng: 153.0251, currency: "AUD" },
  { label: "Manchester, UK", city: "Manchester", country: "United Kingdom", lat: 53.4808, lng: -2.2426, currency: "GBP" },
  { label: "Toronto, ON", city: "Toronto", country: "Canada", lat: 43.6532, lng: -79.3832, currency: "CAD" },
  { label: "Austin, TX", city: "Austin", country: "United States", lat: 30.2672, lng: -97.7431, currency: "USD" },
];

export function emptyJobDetails(currency = "AUD"): JobDetailsInput {
  const p = LOCATION_PRESETS.find((l) => l.currency === currency) ?? LOCATION_PRESETS[0];
  return {
    title: "",
    department: "",
    industry: "Retail",
    employmentType: "part_time",
    positions: 1,
    description: "",
    responsibilities: [],
    locationLabel: p.label,
    city: p.city,
    country: p.country,
    lat: p.lat,
    lng: p.lng,
    arrangement: "onsite",
    salaryMin: 28,
    salaryMax: 32,
    currency: p.currency,
    period: "hour",
    hoursMin: 15,
    hoursMax: 30,
    contractDuration: "",
    startDate: "",
    deadline: "",
    reference: "",
  };
}

export function jobToDetails(job: Job): JobDetailsInput {
  return {
    title: job.title,
    department: job.department,
    industry: job.industry,
    employmentType: job.employmentType,
    positions: job.positions,
    description: job.description,
    responsibilities: job.responsibilities,
    locationLabel: job.location.label,
    city: job.location.city,
    country: job.location.country,
    lat: job.location.lat,
    lng: job.location.lng,
    arrangement: job.arrangement,
    salaryMin: job.salary.min,
    salaryMax: job.salary.max,
    currency: job.salary.currency,
    period: job.salary.period,
    hoursMin: job.weeklyHours.min,
    hoursMax: job.weeklyHours.max,
    contractDuration: job.contractDuration ?? "",
    startDate: job.startDate?.slice(0, 10) ?? "",
    deadline: job.deadline?.slice(0, 10) ?? "",
    reference: job.reference ?? "",
  };
}
