import "server-only";
import { hardBlocks, rosterFit, type HardBlock } from "@/lib/matching/roster-fit";
import type { WeeklyAvailability } from "@/lib/domain/types";
import type { Application, ApplicationSource, Candidate, ClarificationRequest, EssentialOutcome, ImportJob, Job, PipelineStage, Shortlist } from "@/lib/domain/types";
import { freshness } from "@/lib/domain/freshness";
import { shareableVerification } from "@/lib/profile/passport";
import type { EmployerContext } from "@/server/auth/session";
import { visibleJobs } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { screenApplicants } from "@/lib/matching/screen";
import { getJobMatches, matchApplication } from "@/server/services/matching";

export interface ApplicationFilters {
  jobId?: string;
  q?: string;
  essential?: EssentialOutcome;
  stage?: PipelineStage;
  source?: ApplicationSource;
  missingOnly?: boolean;
  minScore?: number;
  shortlistId?: string;
  /** Full pre-interview role-fit pool for one job (not capped; paginated by pageSize). */
  pool?: "ready";
  sort: "score" | "recent" | "name" | "missing" | "roster";
  page: number;
  pageSize: number;
}

export interface ApplicationRow {
  /** 0–100 share of the workplace's hardest-to-fill time this applicant is available for (null with no staffing plan). */
  rosterFit?: number | null;
  rosterLabel?: string;
  id: string;
  candidateId: string;
  candidateName: string;
  photoUrl?: string;
  location: string;
  headline: string;
  jobId: string;
  jobTitle: string;
  stage: PipelineStage;
  source: ApplicationSource;
  appliedAt: string;
  essential: EssentialOutcome;
  score: number | null;
  coverage: number;
  missingCount: number;
  firstMissing?: string;
  summary: string;
  compromises: string[];
  availabilityFreshness: "fresh" | "ageing" | "stale";
  markedForReview: boolean;
  overridden: boolean;
  pendingClarifications: number;
  /** Employer-confirmed roles only. Not used to rank applicants. */
  verifiedEmployment: number;
}

const ESSENTIAL_ORDER: Record<EssentialOutcome, number> = { meets: 0, needs_review: 1, insufficient_info: 2, does_not_meet: 3 };

/** Every hiring stage, in pipeline order. Each has its own tab in Applications. */
export const PIPELINE_STAGES = ["applied", "screening", "clarification", "ready_for_review", "shortlisted", "interview", "offer", "hired", "closed"] as const satisfies readonly PipelineStage[];

export function parseApplicationFilters(sp: Record<string, string | string[] | undefined>, jobId?: string): ApplicationFilters {
  const s = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const essential = s("essential");
  const stage = s("stage");
  const sort = s("sort");
  return {
    jobId: jobId ?? s("job"),
    q: s("q")?.trim().slice(0, 100) || undefined,
    essential: ["meets", "does_not_meet", "insufficient_info", "needs_review"].includes(essential ?? "") ? (essential as EssentialOutcome) : undefined,
    stage: (PIPELINE_STAGES as readonly string[]).includes(stage ?? "") ? (stage as PipelineStage) : undefined,
    source: (s("source") as ApplicationSource) || undefined,
    missingOnly: s("missing") === "1",
    minScore: s("min") ? Math.max(0, Math.min(100, Number(s("min")) || 0)) : undefined,
    shortlistId: s("shortlist"),
    pool: s("pool") === "ready" ? "ready" : undefined,
    sort: sort === "recent" || sort === "name" || sort === "missing" || sort === "roster" ? sort : "score",
    page: Math.max(1, Number(s("page")) || 1),
    pageSize: 50,
  };
}

/** Server-side filtering, sorting and pagination so large jobs (thousands of applicants) stay fast in the browser. */
export interface ApplicationsSource {
  /** Jobs this member can see. */
  jobs: Job[];
  candidates: Candidate[];
  applications: Application[];
  clarifications: ClarificationRequest[];
  shortlists: Shortlist[];
  importJobs: ImportJob[];
  /** Team availability per workplace, for roster fit. */
  teamAvailability?: { workplaceIds: string[]; availability?: WeeklyAvailability | null }[];
}

/** Pass `source` (loaded with the signed-in user's access) on the live site; without it the demo store is read. */
export function queryApplications(ctx: EmployerContext, f: ApplicationFilters, source?: ApplicationsSource) {
  const state = source ?? db();
  const jobs = source ? source.jobs : visibleJobs(ctx);
  const scoped = f.jobId ? jobs.filter((j) => j.id === f.jobId) : jobs;
  const jobIds = new Set(scoped.map((j) => j.id));
  const jobById = new Map(scoped.map((j) => [j.id, j]));
  const candById = new Map(state.candidates.map((c) => [c.id, c]));
  const shortlist = f.shortlistId ? state.shortlists.find((s) => s.id === f.shortlistId && s.orgId === ctx.org.id) : undefined;
  const inShortlist = shortlist ? new Set(shortlist.applicationIds) : null;
  const pendingByApp = new Map<string, number>();
  for (const c of state.clarifications) if (c.status === "pending" && jobIds.has(c.jobId)) pendingByApp.set(c.applicationId, (pendingByApp.get(c.applicationId) ?? 0) + 1);
  const matchesByJob = new Map(scoped.map((j) => [j.id, source ? new Map(source.applications.filter((a) => a.jobId === j.id).map((a) => [a.id, matchApplication(j, a)])) : getJobMatches(j)]));
  // Roster fit: the job's workplace (by name in its location, else the only/first plan) and that team's availability.
  const plans = ctx.org.settings?.staffingPlans ?? {};
  const places = ctx.org.workplaces ?? [];
  const team = source ? (source.teamAvailability ?? []) : ((db() as { employees?: { orgId: string; status: string; workplaceIds: string[]; availability?: WeeklyAvailability | null }[] }).employees ?? []).filter((e) => e.orgId === ctx.org.id && e.status === "active");
  const blockCache = new Map<string, HardBlock[]>();
  const blocksFor = (job: Job): HardBlock[] => {
    if (!blockCache.has(job.id)) {
      const label = `${job.title} ${(job as { locationLabel?: string }).locationLabel ?? ""}`.toLowerCase();
      const place = places.find((w) => plans[w.id] && label.includes(w.label.toLowerCase())) ?? places.find((w) => plans[w.id]);
      const plan = place ? plans[place.id] : undefined;
      blockCache.set(job.id, plan && place ? hardBlocks(plan, team.filter((e) => e.workplaceIds.includes(place.id)).map((e) => e.availability)) : []);
    }
    return blockCache.get(job.id)!;
  };
  const readyRank = new Map<string, number>();
  if (f.pool === "ready") {
    for (const job of scoped) {
      const apps = state.applications.filter((a) => a.jobId === job.id);
      const skipped = state.importJobs.filter((i) => i.jobId === job.id).reduce((n, i) => n + i.duplicateRows, 0);
      const funnel = screenApplicants({
        requirements: job.requirements,
        skippedDuplicates: skipped,
        applicants: apps.flatMap((a) => {
          const c = candById.get(a.candidateId);
          if (!c) return [];
          return [{ id: a.id, email: c.email, appliedAt: a.appliedAt, updatedAt: a.updatedAt, stage: a.stage }];
        }),
        match: (id) => matchesByJob.get(job.id)?.get(id),
      });
      for (const row of funnel.ranked) readyRank.set(row.applicationId, row.rank);
    }
  }
  const q = f.q?.toLowerCase();
  const now = new Date();

  const rows: ApplicationRow[] = [];
  const facets = {
    essential: { meets: 0, does_not_meet: 0, insufficient_info: 0, needs_review: 0 } as Record<EssentialOutcome, number>,
    stage: Object.fromEntries(PIPELINE_STAGES.map((s) => [s, 0])) as Record<PipelineStage, number>,
    missing: 0,
  };
  for (const a of state.applications) {
    if (!jobIds.has(a.jobId)) continue;
    if (inShortlist && !inShortlist.has(a.id)) continue;
    if (f.pool === "ready" && !readyRank.has(a.id)) continue;
    const m = matchesByJob.get(a.jobId)?.get(a.id);
    const c = candById.get(a.candidateId);
    if (!m || !c) continue;
    const job = jobById.get(a.jobId)!;
    if (q) {
      const skills = a.facts.skills?.value.kind === "choices" ? a.facts.skills.value.value.join(" ") : "";
      if (!`${c.fullName} ${c.email} ${c.headline} ${c.location.label} ${skills} ${job.title}`.toLowerCase().includes(q)) continue;
    }
    if (f.source && a.source !== f.source) continue;
    const stageOk = !f.stage || a.stage === f.stage;
    const restOk = (!f.essential || m.essential === f.essential) && (!f.missingOnly || m.missing.length > 0) && (f.minScore === undefined || (m.preferenceScore ?? 0) >= f.minScore);
    // Facets reflect all other filters, so counts stay meaningful while switching outcome or stage.
    if (stageOk) {
      facets.essential[m.essential]++;
      if (m.missing.length) facets.missing++;
    }
    if (restOk) facets.stage[a.stage]++;
    if (!stageOk || !restOk) continue;
    const avFact = a.facts.availability;
    const fit = rosterFit(avFact?.value.kind === "availability" ? avFact.value.value : null, blocksFor(job));
    rows.push({
      rosterFit: fit.fit,
      rosterLabel: fit.label,
      id: a.id,
      candidateId: c.id,
      candidateName: c.fullName,
      photoUrl: c.photo ? `/employer/candidates/${a.id}/photo?v=${encodeURIComponent(c.photo.uploadedAt)}` : undefined,
      location: c.location.label,
      headline: c.headline,
      jobId: job.id,
      jobTitle: job.title,
      stage: a.stage,
      source: a.source,
      appliedAt: a.appliedAt,
      essential: m.essential,
      score: m.preferenceScore,
      coverage: m.preferenceCoverage,
      missingCount: m.missing.length,
      firstMissing: m.missing[0]?.question,
      summary: m.summary,
      compromises: m.compromises,
      availabilityFreshness: avFact ? freshness(avFact.updatedAt, "availability", now).status : "fresh",
      markedForReview: a.markedForReview,
      overridden: !!a.override,
      pendingClarifications: pendingByApp.get(a.id) ?? 0,
      verifiedEmployment: c.experience.filter((entry) => shareableVerification(entry.verification)?.status === "verified").length,
    });
  }

  // People marked for review are pinned to the top, whatever the sort.
  rows.sort((x, y) => {
    if (x.markedForReview !== y.markedForReview) return x.markedForReview ? -1 : 1;
    switch (f.sort) {
      case "recent":
        return y.appliedAt.localeCompare(x.appliedAt);
      case "name":
        return x.candidateName.localeCompare(y.candidateName);
      case "missing":
        return y.missingCount - x.missingCount || ESSENTIAL_ORDER[x.essential] - ESSENTIAL_ORDER[y.essential];
      case "roster":
        // Must-haves first, then who covers the hardest-to-fill times, then score.
        return ESSENTIAL_ORDER[x.essential] - ESSENTIAL_ORDER[y.essential] || (y.rosterFit ?? -1) - (x.rosterFit ?? -1) || (y.score ?? -1) - (x.score ?? -1) || x.id.localeCompare(y.id);
      default: {
        if (f.pool === "ready") return (readyRank.get(x.id) ?? 0) - (readyRank.get(y.id) ?? 0);
        // Equal scores: more complete answers first, then whoever applied first.
        return (
          ESSENTIAL_ORDER[x.essential] - ESSENTIAL_ORDER[y.essential] ||
          (y.score ?? -1) - (x.score ?? -1) ||
          y.coverage - x.coverage ||
          x.appliedAt.localeCompare(y.appliedAt) ||
          x.id.localeCompare(y.id)
        );
      }
    }
  });

  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / f.pageSize));
  const page = Math.min(f.page, pages);
  return { rows: rows.slice((page - 1) * f.pageSize, page * f.pageSize), allRows: rows, total, page, pages, facets, jobs };
}
