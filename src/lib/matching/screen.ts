import type { CriterionStatus, MatchResult, PipelineStage, Requirement } from "@/lib/domain/types";

/** Preview size for job overview cards. The full eligible pool stays accessible via Applications. */
export const INTERVIEW_READY_PREVIEW = 100;

/** @deprecated Use INTERVIEW_READY_PREVIEW — kept so existing imports/tests keep compiling during rename. */
export const INTERVIEW_READY_LIMIT = INTERVIEW_READY_PREVIEW;

/**
 * Stages that are already past "ready for interview consideration".
 * Labelling these people as interview-ready would be untruthful.
 */
export const PAST_READY_FOR_INTERVIEW: ReadonlySet<PipelineStage> = new Set(["interview", "offer", "hired", "closed"]);

/** Stages still before interview where role-fit applicants can be considered for interview. */
export const PRE_INTERVIEW_STAGES: ReadonlySet<PipelineStage> = new Set([
  "applied",
  "screening",
  "clarification",
  "ready_for_review",
  "shortlisted",
]);

export interface ScreenApplicant {
  id: string;
  email: string;
  appliedAt: string;
  updatedAt: string;
  stage: PipelineStage;
}

export interface RankedApplicant {
  applicationId: string;
  rank: number;
  score: number | null;
  coverage: number;
  summary: string;
  stage: PipelineStage;
}

export interface ScreeningFunnel {
  /** Applications plus duplicates rejected before they were stored. */
  received: number;
  duplicatesRemoved: number;
  unique: number;
  /** True when the job has an essential work-rights or availability requirement. */
  eligibilityChecked: boolean;
  ineligible: number;
  eligibilityPending: number;
  eligible: number;
  /** Eligible applicants who also meet every other essential, including skills, experience and role fit. */
  roleFit: number;
  roleFitGap: number;
  matchPending: number;
  /** Role-fit applicants still before interview / offer / hired / closed. */
  readyPool: number;
  /** Role-fit applicants already at interview, offer, hired, or closed. */
  alreadyAdvanced: number;
  /** How many beyond the overview preview size (full pool remains listable). */
  beyondPreview: number;
  /** @deprecated Alias of beyondPreview for older callers. */
  beyondShortlist: number;
  /** Count of pre-interview role-fit applicants (full pool, not capped). */
  interviewReady: number;
  /** Overview preview cap — not a hard eligibility ceiling. */
  limit: number;
  /** Full ranked eligible pool (pre-interview). Callers slice for overview previews. */
  ranked: RankedApplicant[];
}

/** Essential work rights and availability. Other essentials are role fit, scored afterwards. */
export function eligibilityRequirementIds(requirements: Requirement[]): Set<string> {
  const ids = new Set<string>();
  for (const r of requirements) {
    if (r.kind !== "essential") continue;
    if (r.attribute === "work_rights" || r.attribute === "availability" || r.spec.type === "time_range" || r.spec.type === "weekly_availability") ids.add(r.id);
  }
  return ids;
}

function emailKey(email: string): string {
  return email.trim().toLowerCase();
}

function eligibilityStatus(criteria: { requirementId: string; status: CriterionStatus }[], ids: Set<string>): "met" | "not_met" | "pending" | "none" {
  if (ids.size === 0) return "none";
  const relevant = criteria.filter((c) => ids.has(c.requirementId));
  if (relevant.some((c) => c.status === "not_met")) return "not_met";
  if (relevant.some((c) => c.status !== "met")) return "pending";
  return "met";
}

/** Truthful label for the role-fit pool given the applicant's current stage. */
export function readyPoolLabel(stage: PipelineStage): string {
  if (stage === "interview") return "At interview";
  if (stage === "offer") return "Offer stage";
  if (stage === "hired") return "Hired";
  if (stage === "closed") return "Closed";
  return "Ready for interview consideration";
}

/**
 * Reduces a job's applicant pool in order: drop duplicate emails, confirm work
 * rights and availability, keep people who meet the remaining essentials, then
 * rank pre-interview role-fit applicants by preference score. The full eligible
 * pool is returned; overview UIs may show a preview with "showing N of M".
 */
export function screenApplicants(args: {
  requirements: Requirement[];
  applicants: ScreenApplicant[];
  match: (id: string) => MatchResult | undefined;
  skippedDuplicates?: number;
}): ScreeningFunnel {
  const skipped = Math.max(0, args.skippedDuplicates ?? 0);
  const eligibilityIds = eligibilityRequirementIds(args.requirements);
  const ordered = [...args.applicants].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.appliedAt.localeCompare(a.appliedAt));
  const seen = new Set<string>();
  let poolDuplicates = 0;
  const unique: ScreenApplicant[] = [];
  for (const a of ordered) {
    const key = emailKey(a.email) || `id:${a.id}`;
    if (seen.has(key)) {
      poolDuplicates++;
      continue;
    }
    seen.add(key);
    unique.push(a);
  }

  let ineligible = 0;
  let eligibilityPending = 0;
  let eligible = 0;
  let roleFit = 0;
  let roleFitGap = 0;
  let matchPending = 0;
  let alreadyAdvanced = 0;
  const rankable: { applicant: ScreenApplicant; match: MatchResult }[] = [];

  for (const applicant of unique) {
    const match = args.match(applicant.id);
    if (!match) {
      eligibilityPending++;
      continue;
    }
    const gate = eligibilityStatus(match.criteria, eligibilityIds);
    if (gate === "not_met") {
      ineligible++;
      continue;
    }
    if (gate === "pending") {
      eligibilityPending++;
      continue;
    }
    eligible++;
    if (match.essential === "meets") {
      roleFit++;
      if (PAST_READY_FOR_INTERVIEW.has(applicant.stage)) {
        alreadyAdvanced++;
      } else {
        rankable.push({ applicant, match });
      }
    } else if (match.essential === "does_not_meet") {
      roleFitGap++;
    } else {
      matchPending++;
    }
  }

  rankable.sort(
    (a, b) =>
      (b.match.preferenceScore ?? -1) - (a.match.preferenceScore ?? -1) ||
      b.match.preferenceCoverage - a.match.preferenceCoverage ||
      // Equal score and coverage: whoever applied first. Newest-first let a
      // late application jump everyone who applied earlier with the same score.
      a.applicant.appliedAt.localeCompare(b.applicant.appliedAt) ||
      a.applicant.id.localeCompare(b.applicant.id),
  );
  const ranked = rankable.map((row, i) => ({
    applicationId: row.applicant.id,
    rank: i + 1,
    score: row.match.preferenceScore,
    coverage: row.match.preferenceCoverage,
    summary: row.match.summary,
    stage: row.applicant.stage,
  }));

  const beyondPreview = Math.max(0, rankable.length - INTERVIEW_READY_PREVIEW);

  return {
    received: args.applicants.length + skipped,
    duplicatesRemoved: poolDuplicates + skipped,
    unique: unique.length,
    eligibilityChecked: eligibilityIds.size > 0,
    ineligible,
    eligibilityPending,
    eligible,
    roleFit,
    roleFitGap,
    matchPending,
    readyPool: rankable.length,
    alreadyAdvanced,
    beyondPreview,
    beyondShortlist: beyondPreview,
    interviewReady: ranked.length,
    limit: INTERVIEW_READY_PREVIEW,
    ranked,
  };
}
