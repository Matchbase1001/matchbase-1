import "server-only";
import type { Application, EssentialOutcome, Job, MatchResult, MatchingRun } from "@/lib/domain/types";
import { evaluateApplication, type EvaluateOptions } from "@/lib/matching/evaluate";
import { dataMode } from "@/server/db/mode";
import { commit, db, jobEpoch } from "@/server/demo/store";
import { newId } from "@/server/util/ids";

/**
 * Matching service. Evaluation is pure and fast (thousands of applications in
 * milliseconds), so results are computed on the server and cached per job,
 * keyed by requirements version and a per-job data epoch. Each recomputation
 * is recorded as a matching run for auditability.
 */

interface CacheEntry {
  version: number;
  epoch: number;
  results: Map<string, MatchResult>;
}

const g = globalThis as unknown as { __matchbaseMatchCache?: Map<string, CacheEntry> };
const cache: Map<string, CacheEntry> = (g.__matchbaseMatchCache ??= new Map());

export function evaluateOptions(job: Job): EvaluateOptions {
  const hours = job.weeklyHours ? (job.weeklyHours.min + job.weeklyHours.max) / 2 : 0;
  return { jobCountry: job.location.country, hoursPerWeek: hours || 38 };
}

export function matchApplication(job: Job, app: Application): MatchResult {
  return evaluateApplication({ applicationId: app.id, jobId: job.id, requirementsVersion: job.requirementsVersion, requirements: job.requirements, facts: app.facts }, evaluateOptions(job));
}

function matchEpoch(jobId: string): number {
  return dataMode() === "demo" ? jobEpoch(jobId) : 0;
}

export function getJobMatches(job: Job, trigger: MatchingRun["trigger"] = "manual"): Map<string, MatchResult> {
  const epoch = matchEpoch(job.id);
  const hit = cache.get(job.id);
  if (hit && hit.version === job.requirementsVersion && hit.epoch === epoch) return hit.results;

  const started = performance.now();
  const apps = db().applications.filter((a) => a.jobId === job.id);
  const results = new Map<string, MatchResult>();
  const counts: Record<EssentialOutcome, number> = { meets: 0, does_not_meet: 0, insufficient_info: 0, needs_review: 0 };
  for (const app of apps) {
    const r = matchApplication(job, app);
    results.set(app.id, r);
    counts[r.essential]++;
  }
  cache.set(job.id, { version: job.requirementsVersion, epoch, results });

  const state = db();
  const isFirst = !state.matchingRuns.some((m) => m.jobId === job.id);
  const effectiveTrigger = isFirst ? "initial" : hit && hit.version !== job.requirementsVersion ? "requirements_changed" : trigger;
  state.matchingRuns.unshift({
    id: newId("run"),
    orgId: job.orgId,
    jobId: job.id,
    requirementsVersion: job.requirementsVersion,
    trigger: effectiveTrigger,
    applicationsEvaluated: apps.length,
    durationMs: Math.round((performance.now() - started) * 10) / 10,
    counts,
    at: new Date().toISOString(),
  });
  state.matchingRuns.length = Math.min(state.matchingRuns.length, 300);
  commit();
  return results;
}

/** Evaluates one new or changed application and updates a valid cache entry in place, avoiding a full-job recompute. */
export function upsertMatch(job: Job, app: Application): MatchResult {
  const result = matchApplication(job, app);
  const hit = cache.get(job.id);
  if (hit && hit.version === job.requirementsVersion && hit.epoch === matchEpoch(job.id)) hit.results.set(app.id, result);
  return result;
}

export function getMatch(job: Job, applicationId: string): MatchResult | undefined {
  return getJobMatches(job).get(applicationId);
}

export function invalidateJob(jobId: string) {
  cache.delete(jobId);
}

export function outcomeCounts(results: Iterable<MatchResult>) {
  const counts: Record<EssentialOutcome, number> = { meets: 0, does_not_meet: 0, insufficient_info: 0, needs_review: 0 };
  let missing = 0;
  for (const r of results) {
    counts[r.essential]++;
    if (r.missing.length) missing++;
  }
  return { ...counts, withMissing: missing };
}
