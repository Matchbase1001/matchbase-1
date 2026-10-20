import "server-only";
import type { Candidate, CriterionStatus, Job, MatchResult, PipelineStage } from "@/lib/domain/types";
import { profileToFacts } from "@/lib/forms/questions";
import { isDiscoverableBy, toPreview, type CandidatePreview } from "@/server/queries/marketplace";
import { evaluateApplication } from "@/lib/matching/evaluate";
import { compareScoreThenPromotion } from "@/lib/matching/rank";
import { hasActivePlus } from "@/server/services/entitlements";
import { evaluateCandidateSide, type CandidateSideResult } from "@/lib/matching/two-way";
import { db } from "@/server/demo/store";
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
  const state = db();
  return state.jobs.filter((j) => j.status === "open" && j.marketplaceVisible && !candidate.marketplace.hiddenOrgIds.includes(j.orgId));
}

export function recommendedJobs(candidate: Candidate, limit = 4): { job: Job; orgName: string; fit: JobFit }[] {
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

/** Discoverable candidates ranked with the same fit used on the candidate jobs page. */
export function suitableCandidates(job: Job, orgId: string, limit = 5): { preview: CandidatePreview; fit: JobFit }[] {
  const order = { meets: 0, insufficient_info: 1, needs_review: 2, does_not_meet: 3 };
  const state = db();
  return state
    .candidates.filter((candidate) => isDiscoverableBy(candidate, orgId))
    .map((candidate) => {
      const preview = toPreview(candidate);
      // Paid priority comes only from a server-side entitlement record on the
      // candidate's own account — it never alters the score itself.
      preview.promoted = candidate.userId ? hasActivePlus(state, candidate.userId) : false;
      return { preview, fit: jobFit(candidate, job) };
    })
    .filter((row) => row.fit.employerSide.essential !== "does_not_meet")
    .sort((a, b) => order[a.fit.employerSide.essential] - order[b.fit.employerSide.essential] || compareScoreThenPromotion(a.fit.employerSide.preferenceScore, a.preview.promoted === true, b.fit.employerSide.preferenceScore, b.preview.promoted === true))
    .slice(0, limit);
}
