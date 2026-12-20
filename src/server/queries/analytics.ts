import "server-only";
import type { Application, EssentialOutcome, Job, MatchResult, PipelineStage } from "@/lib/domain/types";
import { SOURCE_CHANNEL_LABELS, STAGE_LABELS } from "@/lib/domain/labels";
import { requirementPressure } from "@/lib/simulator/simulate";
import type { EmployerContext } from "@/server/auth/session";
import { visibleJobs } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { loadHiringBoard } from "@/server/queries/live-board";
import { getJobMatches, matchApplication } from "@/server/services/matching";

const FUNNEL: PipelineStage[] = ["applied", "ready_for_review", "shortlisted", "interview", "offer", "hired"];
const ORDER: Record<PipelineStage, number> = { applied: 0, screening: 1, clarification: 2, ready_for_review: 3, shortlisted: 4, interview: 5, offer: 6, hired: 7, closed: -1 };

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Aggregated analytics. Contains counts and rates only — never names or
 * contact details — so it can be exported without exposing personal data.
 */
export async function analyticsData(ctx: EmployerContext, opts: { days: number; jobId?: string }) {
  const live = dataMode() === "supabase" ? await loadHiringBoard(ctx.org.id) : null;
  const state = live
    ? { applications: live.applications, clarifications: live.clarifications }
    : db();
  const jobs = (live ? live.jobs.filter((j) => j.orgId === ctx.org.id) : visibleJobs(ctx)).filter((j) => j.status !== "draft");
  const scoped = opts.jobId ? jobs.filter((j) => j.id === opts.jobId) : jobs;
  const jobIds = new Set(scoped.map((j) => j.id));
  const now = Date.now();
  const since = now - opts.days * 86_400_000;
  const apps = state.applications.filter((a) => jobIds.has(a.jobId) && Date.parse(a.appliedAt) >= since);
  const matchFor = (job: Job, app: Application): MatchResult => (live ? matchApplication(job, app) : getJobMatches(job).get(app.id)!);
  const matches = new Map<string, EssentialOutcome>();
  for (const j of scoped) {
    for (const app of state.applications.filter((a) => a.jobId === j.id)) matches.set(app.id, matchFor(j, app).essential);
  }

  // Daily (or weekly for long periods) application volume by outcome.
  const bucketDays = opts.days > 120 ? 7 : 1;
  const buckets = new Map<string, { date: string; applications: number; meets: number; missing: number }>();
  for (let t = since; t <= now; t += bucketDays * 86_400_000) {
    const key = new Date(t).toISOString().slice(0, 10);
    buckets.set(key, { date: key, applications: 0, meets: 0, missing: 0 });
  }
  const keys = [...buckets.keys()];
  for (const a of apps) {
    const idx = Math.min(keys.length - 1, Math.floor((Date.parse(a.appliedAt) - since) / (bucketDays * 86_400_000)));
    const b = buckets.get(keys[Math.max(0, idx)])!;
    b.applications++;
    const e = matches.get(a.id);
    if (e === "meets") b.meets++;
    if (e === "insufficient_info") b.missing++;
  }

  const sources = new Map<string, { applications: number; meets: number }>();
  for (const a of apps) {
    const s = sources.get(a.source) ?? { applications: 0, meets: 0 };
    s.applications++;
    if (matches.get(a.id) === "meets") s.meets++;
    sources.set(a.source, s);
  }

  const outcomes: Record<EssentialOutcome, number> = { meets: 0, insufficient_info: 0, needs_review: 0, does_not_meet: 0 };
  for (const a of apps) {
    const e = matches.get(a.id);
    if (e) outcomes[e]++;
  }

  const reached = Object.fromEntries(FUNNEL.map((s) => [s, 0])) as Record<PipelineStage, number>;
  for (const a of apps) {
    let max = 0;
    for (const h of a.stageHistory) max = Math.max(max, ORDER[h.to]);
    for (const s of FUNNEL) if (ORDER[s] <= max) reached[s]++;
  }

  const reviewHours = apps.filter((a) => a.firstReviewedAt).map((a) => (Date.parse(a.firstReviewedAt!) - Date.parse(a.appliedAt)) / 3_600_000);

  const clar = state.clarifications.filter((c) => jobIds.has(c.jobId) && Date.parse(c.createdAt) >= since);
  const answered = clar.filter((c) => c.status === "answered" && c.response);
  const answerHours = answered.map((c) => (Date.parse(c.response!.answeredAt) - Date.parse(c.createdAt)) / 3_600_000);
  const resolvedToMeets = clar.filter((c) => c.outcomeChange?.before === "insufficient_info" && c.outcomeChange.after === "meets").length;

  const blockers = scoped
    .flatMap((j) => {
      const results = live
        ? state.applications.filter((a) => a.jobId === j.id).map((a) => matchApplication(j, a))
        : [...getJobMatches(j).values()];
      return requirementPressure(j.requirements, results).map((p) => ({ ...p, job: j.title }));
    })
    .filter((p) => p.notMet + p.unknown > 0)
    .sort((a, b) => b.notMet + b.unknown - (a.notMet + a.unknown))
    .slice(0, 8);

  const perJob = scoped
    .map((j) => {
      const ja = apps.filter((a) => a.jobId === j.id);
      return {
        jobId: j.id,
        title: j.title,
        applications: ja.length,
        meets: ja.filter((a) => matches.get(a.id) === "meets").length,
        shortlisted: ja.filter((a) => ORDER[a.stage] >= ORDER.shortlisted).length,
        hired: ja.filter((a) => a.stage === "hired").length,
      };
    })
    .sort((a, b) => b.applications - a.applications);

  return {
    jobs,
    totals: {
      applications: apps.length,
      meetsRate: apps.length ? outcomes.meets / apps.length : null,
      medianHoursToReview: median(reviewHours),
      clarificationsSent: clar.length,
      clarificationResponseRate: clar.length ? answered.length / clar.length : null,
      medianHoursToAnswer: median(answerHours),
      resolvedToMeets,
      hired: apps.filter((a) => a.stage === "hired").length,
    },
    volume: [...buckets.values()],
    bucketDays,
    sources: [...sources.entries()].map(([k, v]) => ({ source: SOURCE_CHANNEL_LABELS[k as keyof typeof SOURCE_CHANNEL_LABELS] ?? k, ...v })).sort((a, b) => b.applications - a.applications),
    outcomes,
    funnel: FUNNEL.map((s, i) => ({ stage: STAGE_LABELS[s], count: reached[s], conversion: i === 0 || !reached[FUNNEL[i - 1]] ? null : reached[s] / reached[FUNNEL[i - 1]] })),
    clarificationStatus: (["answered", "pending", "declined", "expired", "cancelled"] as const).map((s) => ({ status: s, count: clar.filter((c) => c.status === s).length })),
    blockers,
    perJob,
  };
}

export type AnalyticsData = ReturnType<typeof analyticsData>;
