import { useQuery } from "@tanstack/react-query";
import { api } from "./client";

/** Create a job from the app (/api/v1/employer/job-form, /employer/locations, POST /employer/jobs). */
export interface JobDetails {
  title: string;
  department: string;
  industry: string;
  employmentTypes: string[];
  positions: number;
  description: string;
  responsibilities: string[];
  locationLabel: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  arrangement: "onsite" | "hybrid" | "remote";
  salaryMin: number | string;
  salaryMax: number | string;
  currency: string;
  period: "hour" | "week" | "month" | "year";
  hoursMin: number | string;
  hoursMax: number | string;
  startDate: string;
  deadline: string;
  includeStartDate: boolean;
  includeDeadline: boolean;
  includePay: boolean;
  includeHours: boolean;
  [key: string]: unknown;
}

export interface JobForm {
  defaults: JobDetails;
  industries: string[];
  employmentTypes: { value: string; label: string }[];
  presets: { key: string; label: string; description: string; details: JobDetails; requirementCount: number }[];
  templates: { key: string; label: string; description: string; type: string; defaultKind: "essential" | "preferred"; defaultLabel: string; needsPay: boolean }[];
  canPublish: boolean;
}

export interface LocationMatch {
  label: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
}

export function useJobForm() {
  return useQuery({ queryKey: ["employer", "job-form"], queryFn: () => api.get<JobForm>("/employer/job-form") });
}

export function useLocationSearch(q: string) {
  return useQuery({
    queryKey: ["employer", "locations", q],
    enabled: q.trim().length >= 2,
    queryFn: () => api.get<{ matches: LocationMatch[] }>(`/employer/locations?q=${encodeURIComponent(q.trim())}`),
  });
}
