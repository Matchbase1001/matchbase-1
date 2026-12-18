import type {
  ApplicationListResponse,
  ApplicationSort,
  AvailabilityResponse,
  CandidateApplication,
  CandidateDashboard,
  CandidateInbox,
  CandidateJobDetail,
  CandidateProfile,
  EmployerApplicationDetail,
  EmployerDashboard,
  EmployerInterviewsResponse,
  EmployerJobDetail,
  EmployerJobSummary,
  JobListResponse,
  NotificationsResponse,
  PrivacyResponse,
} from "@contracts";
import type { EssentialOutcome, PipelineStage } from "@domain/types";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { api, qs } from "./client";

/**
 * Query keys. The cache is cleared on sign-in, sign-out and organisation switch, so keys
 * don't need to include the user or organisation.
 */
export const keys = {
  notifications: ["notifications"] as const,
  candidate: {
    all: ["candidate"] as const,
    dashboard: ["candidate", "dashboard"] as const,
    jobs: (f: JobFilters) => ["candidate", "jobs", f] as const,
    job: (id: string) => ["candidate", "job", id] as const,
    applications: ["candidate", "applications"] as const,
    inbox: ["candidate", "inbox"] as const,
    availability: ["candidate", "availability"] as const,
    profile: ["candidate", "profile"] as const,
    privacy: ["candidate", "privacy"] as const,
  },
  employer: {
    all: ["employer"] as const,
    dashboard: (days: number) => ["employer", "dashboard", days] as const,
    jobs: ["employer", "jobs"] as const,
    job: (id: string) => ["employer", "job", id] as const,
    applications: (jobId: string, f: ApplicationFilters) => ["employer", "applications", jobId, f] as const,
    application: (id: string) => ["employer", "application", id] as const,
    interviews: ["employer", "interviews"] as const,
  },
};

export function useNotifications() {
  return useQuery({ queryKey: keys.notifications, queryFn: () => api.get<NotificationsResponse>("/notifications?limit=50") });
}

// Candidate ------------------------------------------------------------------

export interface JobFilters {
  q?: string;
  city?: string;
  fit: "all" | "good";
}

export function useCandidateDashboard() {
  return useQuery({ queryKey: keys.candidate.dashboard, queryFn: () => api.get<CandidateDashboard>("/candidate/dashboard") });
}

export function useJobs(filters: JobFilters) {
  return useInfiniteQuery({
    queryKey: keys.candidate.jobs(filters),
    initialPageParam: 1,
    queryFn: ({ pageParam }) => api.get<JobListResponse>(`/candidate/jobs${qs({ ...filters, page: pageParam, pageSize: 20 })}`),
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
  });
}

export function useCandidateJob(id: string) {
  return useQuery({ queryKey: keys.candidate.job(id), queryFn: () => api.get<CandidateJobDetail>(`/candidate/jobs/${encodeURIComponent(id)}`) });
}

export function useCandidateApplications() {
  return useQuery({ queryKey: keys.candidate.applications, queryFn: () => api.get<{ items: CandidateApplication[] }>("/candidate/applications") });
}

export function useInbox() {
  return useQuery({ queryKey: keys.candidate.inbox, queryFn: () => api.get<CandidateInbox>("/candidate/inbox") });
}

export function useAvailability() {
  return useQuery({ queryKey: keys.candidate.availability, queryFn: () => api.get<AvailabilityResponse>("/candidate/availability") });
}

export function useProfile() {
  return useQuery({ queryKey: keys.candidate.profile, queryFn: () => api.get<CandidateProfile>("/candidate/profile") });
}

export function usePrivacy() {
  return useQuery({ queryKey: keys.candidate.privacy, queryFn: () => api.get<PrivacyResponse>("/candidate/privacy") });
}

// Employer -------------------------------------------------------------------

export interface ApplicationFilters {
  essential?: EssentialOutcome;
  stage?: PipelineStage;
  q?: string;
  missing?: boolean;
  sort: ApplicationSort;
}

export function useEmployerDashboard(days: number) {
  return useQuery({ queryKey: keys.employer.dashboard(days), queryFn: () => api.get<EmployerDashboard>(`/employer/dashboard?days=${days}`) });
}

export function useEmployerJobs() {
  return useQuery({ queryKey: keys.employer.jobs, queryFn: () => api.get<{ items: EmployerJobSummary[] }>("/employer/jobs") });
}

export function useEmployerJob(id: string) {
  return useQuery({ queryKey: keys.employer.job(id), queryFn: () => api.get<EmployerJobDetail>(`/employer/jobs/${encodeURIComponent(id)}`) });
}

export function useJobApplications(jobId: string, filters: ApplicationFilters) {
  return useInfiniteQuery({
    queryKey: keys.employer.applications(jobId, filters),
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api.get<ApplicationListResponse>(
        `/employer/jobs/${encodeURIComponent(jobId)}/applications${qs({
          essential: filters.essential,
          stage: filters.stage,
          q: filters.q,
          missing: filters.missing ? "1" : undefined,
          sort: filters.sort,
          page: pageParam,
          pageSize: 25,
        })}`,
      ),
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
  });
}

export function useApplicationDetail(id: string) {
  return useQuery({ queryKey: keys.employer.application(id), queryFn: () => api.get<EmployerApplicationDetail>(`/employer/applications/${encodeURIComponent(id)}`) });
}

export function useEmployerInterviews() {
  return useQuery({ queryKey: keys.employer.interviews, queryFn: () => api.get<EmployerInterviewsResponse>("/employer/interviews") });
}
