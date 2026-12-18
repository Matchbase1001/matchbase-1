import "server-only";
import type { Application, Candidate, EssentialOutcome, Job, MatchResult, PipelineStage } from "@/lib/domain/types";
import type { EmployerContext } from "@/server/auth/session";
import { canSeeJob, visibleJobs } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import { getJobMatches, matchApplication, outcomeCounts } from "@/server/services/matching";
import type { HiringBoard } from "@/server/queries/live-board";

export interface JobSummary {
  job: Job;
  applications: number;
  counts: Record<EssentialOutcome, number> & { withMissing: number };
  newLast7d: number;
  shortlisted: number;
  pendingClarifications: number;
}

function matchesFor(job: Job, board?: HiringBoard): Map<string, MatchResult> {
  if (!board) return getJobMatches(job);
  const results = new Map<string, MatchResult>();
  for (const application of board.applications) {
    if (application.jobId === job.id) results.set(application.id, matchApplication(job, application));
  }
  return results;
}

export function summariseJob(job: Job, board?: HiringBoard): JobSummary {
  const apps = (board ? board.applications : db().applications).filter((a) => a.jobId === job.id);
  const clarifications = board ? board.clarifications : db().clarifications;
  const weekAgo = Date.now() - 7 * 86_400_000;
  return {
    job,
    applications: apps.length,
    counts: outcomeCounts(matchesFor(job, board).values()),
    newLast7d: apps.filter((a) => Date.parse(a.appliedAt) >= weekAgo).length,
    shortlisted: apps.filter((a) => a.stage === "shortlisted").length,
    pendingClarifications: clarifications.filter((c) => c.jobId === job.id && c.status === "pending").length,
  };
}

const FUNNEL: PipelineStage[] = ["applied", "screening", "clarification", "ready_for_review", "shortlisted", "interview", "offer", "hired"];
const ORDER: Record<PipelineStage, number> = { applied: 0, screening: 1, clarification: 2, ready_for_review: 3, shortlisted: 4, interview: 5, offer: 6, hired: 7, closed: -1 };

export function dashboardData(ctx: EmployerContext, opts: { jobId?: string; days: number }, board?: HiringBoard) {
  const state = board
    ? { applications: board.applications, clarifications: board.clarifications, interviews: board.interviews, auditLogs: [] as DemoState["auditLogs"] }
    : db();
  const jobs = (board ? board.jobs : visibleJobs(ctx)).filter((job) => canSeeJob(ctx, job));
  const scoped = opts.jobId ? jobs.filter((j) => j.id === opts.jobId) : jobs;
  const jobIds = new Set(scoped.map((j) => j.id));
  const since = Date.now() - opts.days * 86_400_000;
  const apps = state.applications.filter((a) => jobIds.has(a.jobId) && Date.parse(a.appliedAt) >= since);

  const matches = new Map<string, MatchResult>();
  for (const j of scoped) for (const [id, r] of matchesFor(j, board)) matches.set(id, r);
  const periodMatches = apps.map((a) => matches.get(a.id)).filter((m): m is MatchResult => !!m);
  const counts = outcomeCounts(periodMatches);

  // Funnel counts applications that reached each stage at least once (from stage history).
  const reached = Object.fromEntries(FUNNEL.map((s) => [s, 0])) as Record<PipelineStage, number>;
  for (const a of apps) {
    let max = 0;
    for (const h of a.stageHistory) if (ORDER[h.to] > max) max = ORDER[h.to];
    for (const s of FUNNEL) if (ORDER[s] <= max) reached[s]++;
  }

  const reviewed = apps.filter((a) => a.firstReviewedAt);
  const avgHoursToReview = reviewed.length ? reviewed.reduce((s, a) => s + (Date.parse(a.firstReviewedAt!) - Date.parse(a.appliedAt)), 0) / reviewed.length / 3_600_000 : null;

  const sources = new Map<string, number>();
  for (const a of apps) sources.set(a.source, (sources.get(a.source) ?? 0) + 1);

  const clarifications = state.clarifications.filter((c) => jobIds.has(c.jobId));
  const pendingClar = clarifications.filter((c) => c.status === "pending").sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const answeredInPeriod = clarifications.filter((c) => c.status === "answered" && c.response && Date.parse(c.response.answeredAt) >= since);
  const sentInPeriod = clarifications.filter((c) => Date.parse(c.createdAt) >= since);

  const now = Date.now();
  const interviews = state.interviews
    .filter((i) => jobIds.has(i.jobId) && Date.parse(i.scheduledAt) >= now - 3_600_000 && i.status !== "cancelled" && i.status !== "completed")
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));

  return {
    jobs,
    scoped,
    totals: {
      activeJobs: scoped.filter((j) => j.status === "open").length,
      applications: apps.length,
      meets: counts.meets,
      insufficient: counts.insufficient_info,
      needsReview: counts.needs_review,
      doesNotMeet: counts.does_not_meet,
      readyForReview: apps.filter((a) => a.stage === "ready_for_review").length,
      shortlisted: apps.filter((a) => a.stage === "shortlisted").length,
      pendingClarifications: pendingClar.length,
      clarificationResponseRate: sentInPeriod.length ? answeredInPeriod.length / sentInPeriod.length : null,
      upcomingInterviews: interviews.length,
      avgHoursToReview,
    },
    funnel: FUNNEL.map((s) => ({ stage: s, count: reached[s] })),
    sources: [...sources.entries()].sort((a, b) => b[1] - a[1]).map(([source, count]) => ({ source, count })),
    pendingClar: pendingClar.slice(0, 6),
    interviews: interviews.slice(0, 5),
    recentActivity: state.auditLogs.filter((l) => l.orgId === ctx.org.id).slice(0, 8),
  };
}

export function candidateName(candidateId: string, candidates?: Pick<Candidate, "id" | "fullName">[]): string {
  if (candidates) return candidates.find((c) => c.id === candidateId)?.fullName ?? "Unknown candidate";
  if (dataMode() === "supabase") return "Unknown candidate";
  return db().candidates.find((c) => c.id === candidateId)?.fullName ?? "Unknown candidate";
}

export function userName(userId: string): string {
  if (userId === "system" || userId === "autopilot") return "Autopilot";
  if (dataMode() === "supabase") return "Unknown user";
  return db().users.find((u) => u.id === userId)?.name ?? "Unknown user";
}

export type AppRow = { app: Application; match: MatchResult | undefined };
