import "server-only";
import type {
  Application,
  Candidate,
  CandidateInvitation,
  ClarificationRequest,
  Interview,
  InterviewFeedback,
  Job,
  TalentPool,
} from "@/lib/domain/types";

export type ListJobsOpts = {
  status?: Job["status"] | Job["status"][];
  marketplaceVisible?: boolean;
};

export type ListApplicationsOpts = {
  jobId?: string;
  candidateId?: string;
  stage?: Application["stage"] | Application["stage"][];
};

export type ListClarificationsOpts = {
  applicationId?: string;
  candidateId?: string;
  status?: ClarificationRequest["status"] | ClarificationRequest["status"][];
};

export type ListInterviewsOpts = {
  applicationId?: string;
  candidateId?: string;
  status?: Interview["status"] | Interview["status"][];
};

export type ListDiscoverableCandidatesOpts = {
  /** Exclude candidates who hid this org. */
  viewerOrgId: string;
  limit?: number;
};

/**
 * Pre-employment hiring + marketplace persistence.
 * Demo and Supabase adapters share shapes; never fall back across modes.
 */
export interface HiringRepo {
  // ---- Jobs ----
  getJob(orgId: string, jobId: string): Promise<Job | null>;
  getJobById(jobId: string): Promise<Job | null>;
  getJobBySlug(slug: string): Promise<Job | null>;
  listJobs(orgId: string, opts?: ListJobsOpts): Promise<Job[]>;
  upsertJob(job: Job): Promise<Job>;
  /** Deletes the job; applications, clarifications and interviews cascade. Returns false when not found. */
  deleteJob(orgId: string, jobId: string): Promise<boolean>;

  // ---- Candidates ----
  getCandidate(candidateId: string): Promise<Candidate | null>;
  getCandidateByUserId(userId: string): Promise<Candidate | null>;
  getCandidateByEmail(email: string): Promise<Candidate | null>;
  /**
   * Whether anyone with this email (any letter case) already applied to the job.
   * Checked with server access, so it also works for people who are signed out.
   */
  hasApplicationForEmail(jobId: string, email: string): Promise<boolean>;
  upsertCandidate(candidate: Candidate): Promise<Candidate>;
  /** Opted-in, not paused, not applicant-only, not hidden from viewerOrgId. */
  listDiscoverableCandidates(opts: ListDiscoverableCandidatesOpts): Promise<Candidate[]>;

  // ---- Applications (unique job_id + candidate_id) ----
  getApplication(orgId: string, applicationId: string): Promise<Application | null>;
  getApplicationById(applicationId: string): Promise<Application | null>;
  listApplications(orgId: string, opts?: ListApplicationsOpts): Promise<Application[]>;
  /**
   * Exactly-once create on (jobId, candidateId). Returns existing row when present
   * (idempotent retries). Does not mutate stage/facts of an existing application.
   */
  insertApplication(application: Application): Promise<{ application: Application; created: boolean }>;
  upsertApplication(application: Application): Promise<Application>;

  // ---- Clarifications ----
  listClarifications(orgId: string, opts?: ListClarificationsOpts): Promise<ClarificationRequest[]>;
  getClarification(orgId: string, id: string): Promise<ClarificationRequest | null>;
  /** Cross-tenant lookup by id (candidate answer / status-link paths). */
  getClarificationById(id: string): Promise<ClarificationRequest | null>;
  /**
   * Insert pending clarification. On unique open (application, requirement, attribute)
   * conflict, returns the existing pending row (idempotent).
   */
  insertClarification(request: ClarificationRequest): Promise<{ request: ClarificationRequest; created: boolean }>;
  upsertClarification(request: ClarificationRequest): Promise<ClarificationRequest>;

  // ---- Interviews ----
  listInterviews(orgId: string, opts?: ListInterviewsOpts): Promise<Interview[]>;
  getInterview(orgId: string, id: string): Promise<Interview | null>;
  /** Cross-tenant lookup by id (candidate confirm / reschedule paths). */
  getInterviewById(id: string): Promise<Interview | null>;
  insertInterview(interview: Interview): Promise<Interview>;
  upsertInterview(interview: Interview): Promise<Interview>;
  appendInterviewFeedback(interviewId: string, feedback: InterviewFeedback): Promise<Interview>;

  // ---- Talent pools ----
  listTalentPools(orgId: string): Promise<TalentPool[]>;
  getTalentPool(orgId: string, poolId: string): Promise<TalentPool | null>;
  upsertTalentPool(pool: TalentPool): Promise<TalentPool>;

  // ---- Marketplace invitations (unique job + candidate) ----
  listInvitations(opts: { orgId?: string; candidateId?: string }): Promise<CandidateInvitation[]>;
  getInvitation(id: string): Promise<CandidateInvitation | null>;
  /**
   * Exactly-once on (jobId, candidateId). Returns existing invitation when present.
   */
  insertInvitation(invitation: CandidateInvitation): Promise<{ invitation: CandidateInvitation; created: boolean }>;
  upsertInvitation(invitation: CandidateInvitation): Promise<CandidateInvitation>;

  /**
   * Whether any verified organisation already holds this ABN exclusively.
   * Used at signup / ABN check — never invents a false negative.
   */
  abnHeldByVerifiedOrganisation(abn: string, exceptOrgId?: string): Promise<boolean>;
}
