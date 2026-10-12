import type { CriterionStatus, MatchResult, PipelineStage, Requirement } from "@/lib/domain/types";

/** Illustrative interview list. The hiring team makes every final decision. */
export const INTERVIEW_READY_LIMIT = 100;

const PAST_INTERVIEW: ReadonlySet<PipelineStage> = new Set(["hired", "closed"]);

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
  /** Role-fit applicants still in process, before the shortlist cap. */
  readyPool: number;
  beyondShortlist: number;
  interviewReady: number;
  limit: number;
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

/**
 * Reduces a job's applicant pool in order: drop duplicate emails, confirm work
 * rights and availability, keep people who meet the remaining essentials, then
 * rank that group by preference score and keep an illustrative shortlist.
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
      if (!PAST_INTERVIEW.has(applicant.stage)) rankable.push({ applicant, match });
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
      b.applicant.appliedAt.localeCompare(a.applicant.appliedAt),
  );
  const ranked = rankable.slice(0, INTERVIEW_READY_LIMIT).map((row, i) => ({
    applicationId: row.applicant.id,
    rank: i + 1,
    score: row.match.preferenceScore,
    coverage: row.match.preferenceCoverage,
    summary: row.match.summary,
  }));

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
    beyondShortlist: Math.max(0, rankable.length - INTERVIEW_READY_LIMIT),
    interviewReady: ranked.length,
    limit: INTERVIEW_READY_LIMIT,
    ranked,
  };
}
