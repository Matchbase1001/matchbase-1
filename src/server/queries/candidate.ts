import "server-only";
import type { Candidate, CriterionStatus, Job, MatchResult, PipelineStage } from "@/lib/domain/types";
import { profileToFacts } from "@/lib/forms/questions";
import { evaluateApplication } from "@/lib/matching/evaluate";
import { evaluateCandidateSide, type CandidateSideResult } from "@/lib/matching/two-way";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { scorePremiumMatch, type MatchScore } from "@/lib/premium/match-score";
import { evaluateOptions } from "@/server/services/matching";

export interface CandidateApplicationRow {
  id: string;
  jobId: string;
  jobTitle: string;
  orgName: string;
  location: string;
  stage: PipelineStage;
  appliedAt: string;
  updatedAt: string;
  pendingQuestions: number;
  nextInterview?: { id: string; at: string; timezone: string; format: string; status: string; location: string; durationMinutes: number };
}

export function candidateApplications(candidate: Candidate): CandidateApplicationRow[] {
  if (dataMode() === "supabase") return [];
  const state = db();
  return state.applications
    .filter((a) => a.candidateId === candidate.id)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((a) => {
      const job = state.jobs.find((j) => j.id === a.jobId)!;
      const org = state.organisations.find((o) => o.id === a.orgId)!;
      const interview = state.interviews
        .filter((i) => i.applicationId === a.id && (i.status === "proposed" || i.status === "confirmed" || i.status === "reschedule_requested") && Date.parse(i.scheduledAt) > Date.now())
        .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt))[0];
      return {
        id: a.id,
        jobId: job.id,
        jobTitle: job.title,
        orgName: org.name,
        location: job.location.label,
        stage: a.stage,
        appliedAt: a.appliedAt,
        updatedAt: a.updatedAt,
        pendingQuestions: state.clarifications.filter((c) => c.applicationId === a.id && c.status === "pending").length,
        nextInterview: interview
          ? {
              id: interview.id,
              at: interview.scheduledAt,
              timezone: interview.timezone,
              format: interview.format,
              status: interview.status,
              location: interview.locationOrLink,
              durationMinutes: interview.durationMinutes,
            }
          : undefined,
      };
    });
}

export interface JobFit {
  employerSide: MatchResult;
  candidateSide: CandidateSideResult;
}

/**
 * Two-way fit preview for a candidate browsing jobs: how their profile meets
 * the employer's requirements, and how the job meets their own preferences.
 */
export function jobFit(candidate: Candidate, job: Job): JobFit {
  const facts = profileToFacts(candidate);
  const employerSide = evaluateApplication(
    { applicationId: `preview-${candidate.id}`, jobId: job.id, requirementsVersion: job.requirementsVersion, requirements: job.requirements, facts },
    evaluateOptions(job),
  );
  return { employerSide, candidateSide: evaluateCandidateSide(job, candidate) };
}

export const CANDIDATE_CRITERION_TEXT: Record<CriterionStatus, string> = {
  met: "Your profile meets this",
  partial: "Partly matches your profile",
  not_met: "Doesn't match your profile",
  unknown: "You'll be asked about this",
  needs_review: "The employer will review this",
};

/** Jobs a candidate can browse: open and listed on the marketplace by the employer. */
export function browsableJobs(candidate: Candidate): Job[] {
  if (dataMode() === "supabase") return [];
  const state = db();
  return state.jobs.filter((j) => j.status === "open" && j.marketplaceVisible && !candidate.marketplace.hiddenOrgIds.includes(j.orgId));
}

export async function listBrowsableJobs(candidate: Candidate): Promise<{ job: Job; orgName: string }[]> {
  if (dataMode() === "demo") {
    const state = db();
    return browsableJobs(candidate).map((job) => ({ job, orgName: state.organisations.find((o) => o.id === job.orgId)?.name ?? "Employer" }));
  }
  const { listPublicJobs } = await import("@/server/queries/hiring-data");
  const jobs = await listPublicJobs();
  return jobs.filter((row) => !candidate.marketplace.hiddenOrgIds.includes(row.job.orgId));
}

export function recommendedJobs(candidate: Candidate, limit = 4): { job: Job; orgName: string; fit: JobFit }[] {
  if (dataMode() === "supabase") return [];
  const state = db();
  const applied = new Set(state.applications.filter((a) => a.candidateId === candidate.id).map((a) => a.jobId));
  const order = { meets: 0, insufficient_info: 1, needs_review: 2, does_not_meet: 3 };
  return browsableJobs(candidate)
    .filter((j) => !applied.has(j.id))
    .map((job) => ({ job, orgName: state.organisations.find((o) => o.id === job.orgId)?.name ?? "", fit: jobFit(candidate, job) }))
    .filter((r) => r.fit.employerSide.essential !== "does_not_meet" && !r.fit.candidateSide.dimensions.some((d) => d.status === "misaligned" && (d.key === "location" || d.key === "arrangement")))
    .sort((a, b) => order[a.fit.employerSide.essential] - order[b.fit.employerSide.essential] || b.fit.candidateSide.alignedCount - a.fit.candidateSide.alignedCount)
    .slice(0, limit);
}

export interface HomeRecommendation {
  job: Job;
  orgName: string;
  /** Documented match across skills, experience, qualifications, location, pay, and preferences. Null when nothing was comparable. */
  percent: number | null;
  reason: string;
}

export interface HomeRecommendationResult {
  jobs: HomeRecommendation[];
  /** Relevant open roles left off the list because an application already exists. */
  appliedMatches: number;
}

const GENERIC_ROLE_WORDS = new Set([
  "team", "member", "assistant", "shift", "supervisor", "worker", "officer", "support",
  "manager", "senior", "junior", "specialist", "coordinator", "night", "staff", "general",
  "level", "based", "lead", "leader", "operator", "operative",
]);

/**
 * Home recommendations only. A job is included when location and arrangement
 * are not a mismatch, essentials are not already failed, and skills or
 * role experience actually overlap. Years of experience alone is not enough,
 * and unrelated open roles are left out.
 */
export function homeRecommendations(candidate: Candidate, limit = 3): HomeRecommendationResult {
  if (dataMode() === "supabase") return { jobs: [], appliedMatches: 0 };
  const state = db();
  const applied = new Set(state.applications.filter((a) => a.candidateId === candidate.id).map((a) => a.jobId));
  const relevant = browsableJobs(candidate)
    .map((job) => {
      const fit = jobFit(candidate, job);
      const score = scorePremiumMatch(candidate, job);
      return { job, orgName: state.organisations.find((o) => o.id === job.orgId)?.name ?? "Employer", fit, score };
    })
    .filter((row) => homeJobIsRelevant(candidate, row.job, row.fit, row.score))
    .sort((a, b) => (b.score.percent ?? 0) - (a.score.percent ?? 0));
  const open = relevant.filter((row) => !applied.has(row.job.id));
  return {
    appliedMatches: relevant.length - open.length,
    jobs: open.slice(0, limit).map((row) => ({
      job: row.job,
      orgName: row.orgName,
      percent: row.score.percent,
      reason: homeJobReason(candidate, row.job, row.score, row.fit),
    })),
  };
}

function homeJobIsRelevant(candidate: Candidate, job: Job, fit: JobFit, score: MatchScore): boolean {
  if (fit.employerSide.essential === "does_not_meet") return false;
  const location = fit.candidateSide.dimensions.find((d) => d.key === "location");
  const arrangement = fit.candidateSide.dimensions.find((d) => d.key === "arrangement");
  if (location?.status === "misaligned" || arrangement?.status === "misaligned") return false;
  return skillOverlap(score) || experienceOverlaps(candidate, job);
}

function homeJobReason(candidate: Candidate, job: Job, score: MatchScore, fit: JobFit): string {
  const location = fit.candidateSide.dimensions.find((d) => d.key === "location");
  const parts: string[] = [];
  if (skillOverlap(score)) parts.push("skills");
  if (experienceOverlaps(candidate, job)) parts.push("experience");
  if (location?.status === "aligned" || location?.status === "partial") parts.push("location");
  if (!parts.length) return "Fits the requirements saved on your profile.";
  if (parts.length === 1) return `Matches your ${parts[0]}.`;
  return `Matches your ${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}.`;
}

function skillOverlap(score: MatchScore): boolean {
  const skills = score.categories.find((c) => c.key === "skills")?.score;
  return skills !== null && skills !== undefined && skills >= 55;
}

/** Shared industry, or a distinctive word in a saved role title. Generic words such as "shift" do not count. */
function experienceOverlaps(candidate: Candidate, job: Job): boolean {
  const industries = new Set(
    [...candidate.experience.map((role) => role.industry), ...(candidate.preferences.industries ?? [])].flatMap(roleTokens),
  );
  if (roleTokens(job.industry).some((word) => industries.has(word))) return true;
  const titles = new Set(
    [...candidate.experience.map((role) => role.title), ...(candidate.preferences.desiredTitles ?? [])].flatMap((value) =>
      roleTokens(value).filter((word) => !GENERIC_ROLE_WORDS.has(word)),
    ),
  );
  return roleTokens(job.title).some((word) => !GENERIC_ROLE_WORDS.has(word) && titles.has(word));
}

function roleTokens(value: string): string[] {
  return value.toLowerCase().split(/[^a-z0-9+]+/).filter((word) => word.length > 3);
}

